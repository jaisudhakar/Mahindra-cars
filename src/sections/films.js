// Films: a rev counter made of seven wedges, each a still from a drive. Scroll swings the needle
// from idle to the red line; the wedge it points at comes alive.
import { gsap } from 'gsap';
import ASSETS from '../data/assets.json';
import { store } from '../store.js';
import { $, clamp, lerp } from '../ui.js';
import { isTouch, reducedMotion } from '../gl/stage.js';
import { engineOn, engineStop, tick as click } from '../audio.js';

const BASE = import.meta.env.BASE_URL + 'img/films/';
const FILMS = [
  { f: 'film1_idle', title: 'Cold start', text: 'Night, a quiet cabin, and the dash wakes up one light at a time.', fx: 'rain' },
  { f: 'film2_wheel', title: 'First bite', text: 'Wet tarmac, a turn of the wheel and the first bite of grip.', fx: 'rain' },
  { f: 'film3_tunnel', title: 'The tunnel', text: 'Lamps flick past overhead and the exit grows white.', fx: 'streaks' },
  { f: 'film4_expressway', title: 'Night run', text: 'The expressway drawn in long red and white lines.', fx: 'streaks' },
  { f: 'film5_ghats', title: 'The ghats', text: 'Monsoon, waterfalls on both sides and bends that never stop.', fx: 'mist' },
  { f: 'film6_desert', title: 'Convoy', text: 'Three cars, one dust cloud and the sun going down behind it.', fx: 'dust' },
  { f: 'film7_redline', title: 'Redline', text: 'The coast road at dusk, with the foot all the way down.', fx: 'streaks' },
];
// films with a Kling video clip in public/img/films/<name>.mp4
const VIDEOS = new Set(['film1_idle', 'film7_redline']);
const RPM0 = 800;
const RPM1 = 7000;

export function initFilms() {
  const sec = $('#films');
  const cv = $('.fm-canvas', sec);
  const g = cv.getContext('2d');
  const rpmEl = $('.fm-rpm', sec);
  const title = $('.fm-title', sec);
  const text = $('.fm-text', sec);
  const pauseBtn = $('.fm-pause', sec);
  const imgs = FILMS.map((f) => {
    const im = new Image();
    im.decoding = 'async';
    im.src = `${BASE}${f.f}_s.webp`;
    return im;
  });
  // films that have a Kling clip play it in their wedge; the still shows until it is ready
  const vids = FILMS.map((f) => {
    if (!VIDEOS.has(f.f)) return null;
    const v = document.createElement('video');
    v.muted = true;
    v.loop = true;
    v.playsInline = true;
    v.preload = 'metadata';
    v.poster = `${BASE}${f.f}_s.webp`;
    v.src = `${BASE}${f.f}.mp4`;
    // a clip that has only loaded its metadata can draw as a black frame, so wait for real frames
    v.addEventListener('playing', () => { v.dataset.live = '1'; }, { once: true });
    return v;
  });
  const source = (i) => {
    const v = vids[i];
    if (v && v.dataset.live && v.readyState >= 2 && v.videoWidth) return v;
    const im = imgs[i];
    return im.complete && im.naturalWidth ? im : null;
  };
  // only the clips near the needle play, to spare the battery
  function syncVideos(active) {
    vids.forEach((v, i) => {
      if (!v) return;
      const want = visible && !S.paused && !reducedMotion && Math.abs(i - active) <= 1;
      if (want && v.paused) {
        v.preload = 'auto';
        v.play().catch(() => {});
      } else if (!want && !v.paused) v.pause();
    });
  }

  let W = 0;
  let H = 0;
  let dpr = 1;
  const resize = () => {
    dpr = Math.min(2, devicePixelRatio || 1);
    W = cv.clientWidth;
    H = cv.clientHeight;
    cv.width = W * dpr;
    cv.height = H * dpr;
  };
  addEventListener('resize', resize);

  const S = { p: 0, needle: 0, nv: 0, open: 0, active: -1, paused: false, t: 0, glow: new Array(7).fill(0), parts: [] };
  pauseBtn.addEventListener('click', () => {
    S.paused = !S.paused;
    pauseBtn.setAttribute('aria-pressed', S.paused);
    pauseBtn.textContent = S.paused ? 'Play' : 'Pause';
    syncVideos(S.active);
  });
  $('.fm-large', sec).addEventListener('click', () => openLarge(Math.max(0, S.active)));

  let visible = false;
  let opened = false;
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible && !opened) {
      opened = true;
      gsap.to(S, { open: 1, duration: reducedMotion ? 0 : 1.8, ease: 'expo.out', delay: 0.15 });
    }
    if (!visible) {
      engineStop();
      vids.forEach((v) => v && !v.paused && v.pause());
    }
  }).observe(sec);

  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    if (!visible) return;
    if (!W) resize();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!S.paused) S.t += dt;
    const r = sec.getBoundingClientRect();
    const p = clamp(-r.top / (r.height - innerHeight), 0, 1);
    // the needle follows scroll on a spring, so it overshoots and settles like a real one
    const want = p;
    const acc = (want - S.needle) * 120 - S.nv * 14;
    S.nv += acc * dt;
    S.needle += S.nv * dt;
    if (reducedMotion) S.needle = want;
    const n = clamp(S.needle, 0, 1);
    const rpm = Math.round(RPM0 + (RPM1 - RPM0) * n);
    rpmEl.firstElementChild.textContent = (Math.round(rpm / 10) * 10).toLocaleString('en-GB');
    rpmEl.classList.toggle('red', rpm > 6000);
    if (store.get().sound) engineOn()?.setRpm(rpm);
    const active = clamp(Math.floor(n * 7), 0, 6);
    if (active !== S.active) {
      S.active = active;
      title.textContent = FILMS[active].title;
      text.textContent = FILMS[active].text;
      gsap.fromTo([title, text], { y: 10, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.5, stagger: 0.05, ease: 'expo.out' });
      click(0.1);
    }
    for (let i = 0; i < 7; i++) S.glow[i] = lerp(S.glow[i], i === active ? 1 : 0, Math.min(1, dt * 6));
    syncVideos(active);
    draw(n, dt);
  }
  requestAnimationFrame(frame);

  function draw(n, dt) {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const narrow = W < H;
    const cx = W / 2;
    const cy = narrow ? H * 0.68 : H * 0.95;
    const R = narrow ? Math.min(W * 0.48, H * 0.5) : Math.min(W * 0.36, H * 0.74);
    const r0 = R * 0.26;
    const a0 = Math.PI;
    const span = Math.PI;
    const wedge = span / 7;
    const op = S.open;

    // background: the active still, big and blurred
    const act = source(S.active);
    if (act) {
      g.save();
      g.globalAlpha = 0.28;
      g.filter = 'blur(30px) saturate(1.3)';
      cover(g, act, -40, -40, W + 80, H + 80, 1.1);
      g.restore();
      g.fillStyle = 'rgba(5,7,10,0.55)';
      g.fillRect(0, 0, W, H);
    }

    // seven wedges, fanning open
    for (let i = 0; i < 7; i++) {
      const local = clamp(op * 1.6 - i * 0.09, 0, 1);
      if (local <= 0) continue;
      const e = 1 - Math.pow(1 - local, 3);
      const s0 = a0 + i * wedge * e;
      const s1 = s0 + wedge * e - 0.012;
      const gl = S.glow[i];
      const rr = R * (1 + gl * 0.06);
      g.save();
      g.beginPath();
      g.arc(cx, cy, rr, s0, s1);
      g.arc(cx, cy, r0, s1, s0, true);
      g.closePath();
      g.clip();
      const im = source(i);
      if (im) {
        // Ken Burns: a slow push and drift, faster on the live wedge
        const k = 1.12 + 0.08 * Math.sin(S.t * 0.15 + i) + gl * 0.06;
        const mx = Math.cos(S.t * 0.1 + i * 2) * 30;
        g.globalAlpha = 0.35 + 0.65 * (0.25 + gl * 0.75);
        cover(g, im, cx - rr + mx, cy - rr, rr * 2, rr, k);
        g.globalAlpha = 1;
      }
      if (gl > 0.02) overlay(g, FILMS[i].fx, cx, cy, rr, gl, dt);
      // darken the edges of each wedge
      const grd = g.createRadialGradient(cx, cy, r0, cx, cy, rr);
      grd.addColorStop(0, 'rgba(5,7,10,0.7)');
      grd.addColorStop(0.35, 'rgba(5,7,10,0)');
      grd.addColorStop(1, `rgba(5,7,10,${0.35 - gl * 0.3})`);
      g.fillStyle = grd;
      g.fillRect(cx - rr, cy - rr, rr * 2, rr * 2);
      g.restore();
      // the wedge number
      const am = (s0 + s1) / 2;
      g.fillStyle = gl > 0.5 ? '#fff' : 'rgba(243,245,247,0.55)';
      g.font = `800 ${Math.round(R * 0.07)}px "Archivo Variable", sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(i + 1), cx + Math.cos(am) * (rr + R * 0.07), cy + Math.sin(am) * (rr + R * 0.07));
    }

    // tick ring, with the last stretch in red
    for (let k = 0; k <= 70; k++) {
      const a = a0 + (k / 70) * span * op;
      const major = k % 10 === 0;
      const red = k >= 60;
      g.strokeStyle = red ? '#e0241b' : major ? 'rgba(243,245,247,0.9)' : 'rgba(243,245,247,0.35)';
      g.lineWidth = major ? 2.5 : 1;
      const ri = R * (major ? 1.015 : 1.03);
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * ri, cy + Math.sin(a) * ri);
      g.lineTo(cx + Math.cos(a) * R * 1.05, cy + Math.sin(a) * R * 1.05);
      g.stroke();
    }
    g.strokeStyle = 'rgba(224,36,27,0.9)';
    g.lineWidth = 4;
    g.beginPath();
    g.arc(cx, cy, R * 1.06, a0 + span * (6 / 7) * op, a0 + span * op);
    g.stroke();

    // needle
    const an = a0 + span * n * op;
    g.save();
    g.shadowColor = '#e0241b';
    g.shadowBlur = 18;
    g.strokeStyle = '#ff3b30';
    g.lineWidth = 4;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(cx - Math.cos(an) * r0 * 0.3, cy - Math.sin(an) * r0 * 0.3);
    g.lineTo(cx + Math.cos(an) * R * 1.08, cy + Math.sin(an) * R * 1.08);
    g.stroke();
    g.restore();
    // hub
    g.fillStyle = '#0a0c0f';
    g.beginPath();
    g.arc(cx, cy, r0 * 0.92, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(243,245,247,0.2)';
    g.lineWidth = 1;
    g.stroke();
    g.fillStyle = 'rgba(243,245,247,0.6)';
    g.font = `700 ${Math.round(r0 * 0.16)}px "Archivo Variable", sans-serif`;
    g.textAlign = 'center';
    g.fillText('× 1000 RPM', cx, cy - r0 * 0.35);
  }

  function overlay(g, kind, cx, cy, R, a, dt) {
    if (reducedMotion || S.paused) return;
    const P = S.parts;
    if (P.length < 160) {
      for (let k = 0; k < 4; k++) P.push({ x: cx + (Math.random() - 0.5) * 2 * R, y: cy - Math.random() * R, v: Math.random(), l: Math.random() });
    }
    g.save();
    g.globalAlpha = a;
    for (const q of P) {
      if (kind === 'rain') {
        q.y += 900 * dt * (0.7 + q.v * 0.6);
        q.x -= 120 * dt;
        g.strokeStyle = 'rgba(200,215,235,0.35)';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(q.x, q.y);
        g.lineTo(q.x + 4, q.y - 18);
        g.stroke();
      } else if (kind === 'streaks') {
        // light streaks rushing out from the middle
        const dx = q.x - cx;
        const dy = q.y - cy + R * 0.5;
        const d = Math.hypot(dx, dy) || 1;
        q.x += (dx / d) * 1400 * dt * (0.4 + q.v);
        q.y += (dy / d) * 1400 * dt * (0.4 + q.v);
        g.strokeStyle = q.v > 0.5 ? 'rgba(255,90,70,0.5)' : 'rgba(255,240,220,0.45)';
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(q.x, q.y);
        g.lineTo(q.x - (dx / d) * 40, q.y - (dy / d) * 40);
        g.stroke();
      } else if (kind === 'dust' || kind === 'mist') {
        q.x += (kind === 'dust' ? 60 : 20) * dt * (0.5 + q.v);
        q.y -= 10 * dt;
        const r = 30 + q.v * 60;
        const grd = g.createRadialGradient(q.x, q.y, 0, q.x, q.y, r);
        const c = kind === 'dust' ? '230,180,120' : '220,230,240';
        grd.addColorStop(0, `rgba(${c},0.12)`);
        grd.addColorStop(1, `rgba(${c},0)`);
        g.fillStyle = grd;
        g.fillRect(q.x - r, q.y - r, r * 2, r * 2);
      }
      if (q.y > cy + 10 || q.y < cy - R * 1.2 || Math.abs(q.x - cx) > R * 1.2) Object.assign(q, { x: cx + (Math.random() - 0.5) * 2 * R, y: kind === 'rain' ? cy - R : cy - Math.random() * R });
    }
    g.restore();
  }

  function openLarge(i) {
    const dlg = $('.viewer');
    const vimg = $('img', dlg);
    const vv = $('video', dlg);
    const hasClip = VIDEOS.has(FILMS[i].f);
    vimg.src = `${BASE}${FILMS[i].f}.webp`;
    vimg.alt = FILMS[i].title;
    vv.hidden = !hasClip;
    if (hasClip) {
      vv.poster = vimg.src;
      vv.src = `${BASE}${FILMS[i].f}.mp4`;
      vv.play().catch(() => {});
    }
    $('.viewer-cap h3', dlg).textContent = FILMS[i].title;
    $('.viewer-cap p', dlg).textContent = `${FILMS[i].text} ${hasClip ? 'Film' : 'Still'} generated with Kling AI.`;
    window.__lenis?.stop();
    dlg.showModal();
    gsap.fromTo(dlg, { clipPath: 'circle(0% at 50% 95%)' }, { clipPath: 'circle(150% at 50% 95%)', duration: 1.1, ease: 'expo.inOut' });
    gsap.fromTo(vimg, { scale: 1.25 }, { scale: 1.08, duration: 6, ease: 'power1.out' });
  }
}

function cover(g, im, x, y, w, h, k = 1) {
  const ir = (im.videoWidth || im.naturalWidth) / (im.videoHeight || im.naturalHeight);
  let dw = w * k;
  let dh = dw / ir;
  if (dh < h * k) {
    dh = h * k;
    dw = dh * ir;
  }
  g.drawImage(im, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}
