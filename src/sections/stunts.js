// Sideways: eight stunt photographs hanging over a winding road. Drag them and they swing out
// like a tail stepping out, leave smoke, and the room takes the colour of the middle picture.
import { gsap } from 'gsap';
import ASSETS from '../data/assets.json';
import { $, clamp, lerp } from '../ui.js';
import { isTouch, reducedMotion } from '../gl/stage.js';
import { tyre, whoosh } from '../audio.js';

const BASE = import.meta.env.BASE_URL + 'img/stunts/';
const STUNTS = [
  { f: 'stunt1_drift', car: 'Thar', title: 'Dust drift', where: 'Jaisalmer, golden hour', text: 'Tail out on loose sand, front wheels pointing the other way.' },
  { f: 'stunt2_splash', car: 'Scorpio-N', title: 'River crossing', where: 'Coorg, after the rain', text: 'Bow wave out front and no lifting off.' },
  { f: 'stunt3_crawl', car: 'Thar ROXX', title: 'Rock crawl', where: 'Spiti, 4,000 m up', text: 'Slow, steady and one wheel looking for grip.' },
  { f: 'stunt4_gravel', car: 'XUV700', title: 'Forest stage', where: 'Gravel, flat out', text: 'Gravel spraying off the outside wheels at the apex.' },
  { f: 'stunt5_slide', car: 'BE 6', title: 'Wet circuit', where: 'Night, full lock', text: 'Full lock on a wet track, all of it under the lights.' },
  { f: 'stunt6_dune', car: 'Thar', title: 'Dune jump', where: 'Thar desert, all four off', text: 'Over the crest with all four wheels in the air.' },
  { f: 'stunt7_puddle', car: 'XUV 3XO', title: 'Monsoon street', where: 'Mumbai, neon and rain', text: 'A wall of spray from the puddle by the kerb.' },
  { f: 'stunt8_hairpin', car: 'XEV 9e', title: 'Dawn hairpin', where: 'Western Ghats, first light', text: 'Turned in early, the tail stepping out on the climb.' },
];

export function initStunts() {
  const sec = $('#stunts');
  const stick = $('.st-sticky', sec);
  const track = $('.st-track', sec);
  const smokeCv = $('.st-smoke', sec);
  const sg = smokeCv.getContext('2d');
  const road = $('.st-road', sec);
  stick.dataset.cursor = 'drag';

  const cards = STUNTS.map((s, i) => {
    const el = document.createElement('div');
    el.className = 'st-card';
    el.setAttribute('role', 'listitem');
    el.innerHTML = `<div class="tail"><img src="${BASE}${s.f}_s.webp" alt="${s.car}: ${s.title}" draggable="false" loading="lazy" /><span class="no tab">${String(i + 1).padStart(2, '0')}</span><div class="cap"><h3>${s.title}</h3><p class="tx">${s.text}</p><p class="by"><b>${s.car}</b><br />${s.where}</p></div><span class="open">Open</span></div>`;
    track.append(el);
    return { el, s, i, ang: 0, vel: 0, k: 70 + ((i * 53) % 7) * 16, damp: 7 + (i % 3) * 2, x: 0, y: 0, color: ASSETS.stunts[s.f]?.color || '#333' };
  });

  // the road is a gentle wave; cards hang from it
  let W = 0;
  let H = 0;
  let cw = 0;
  let ch = 0;
  let gap = 0;
  let total = 0;
  const roadY = (x) => {
    const u = x / Math.max(W, 1100);
    return H * (W < 700 ? 0.8 : 0.83) + Math.min(W, H) * 0.06 * (Math.sin(u * Math.PI * 2 * 0.85 + 0.6) + 0.45 * Math.sin(u * Math.PI * 5.2));
  };
  function layout() {
    const r = stick.getBoundingClientRect();
    W = r.width;
    H = r.height;
    cw = cards[0].el.offsetWidth;
    ch = cards[0].el.offsetHeight;
    gap = cw * (W < 700 ? 0.12 : 0.08);
    total = cards.length * (cw + gap);
    smokeCv.width = W;
    smokeCv.height = H;
    // redraw the road from the same curve: the band, the kerb on its lower edge, the words on it
    road.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const band = Math.max(70, Math.min(150, H * 0.13));
    const path = (dy) => {
      let d = '';
      for (let x = -60; x <= W + 60; x += 16) d += `${x === -60 ? 'M' : 'L'}${x} ${(roadY(x) + dy).toFixed(1)}`;
      return d;
    };
    road.querySelector('.road-base').setAttribute('d', path(band * 0.42));
    road.querySelector('.road-base').style.strokeWidth = band;
    road.querySelectorAll('.road-kerb, .road-kerb2').forEach((p) => {
      p.setAttribute('d', path(band * 0.92));
      p.style.strokeWidth = band * 0.12;
    });
    road.querySelector('#road-text').setAttribute('d', path(band * 0.66));
    road.querySelector('text').style.fontSize = `${band * 0.5}px`;
  }
  addEventListener('resize', layout);

  // drag with inertia, snapping to a card, looping forever
  let off = 0;
  let vel = 0;
  let target = null;
  let drag = null;
  let lastMove = 0;
  stick.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    drag = { x: e.clientX, y: e.clientY, off, t: performance.now(), moved: 0, axis: null, id: e.pointerId };
    target = null;
  });
  addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.axis && Math.abs(dx) + Math.abs(dy) > 6) {
      drag.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if (drag.axis === 'x') {
        stick.classList.add('drag');
        try {
          stick.setPointerCapture(drag.id);
        } catch {}
      }
    }
    if (drag.axis !== 'x') return;
    const now = performance.now();
    const n = drag.off + dx * 1.1;
    vel = lerp(vel, ((n - off) / Math.max(1, now - lastMove)) * 16, 0.5);
    off = n;
    lastMove = now;
    drag.moved = Math.max(drag.moved, Math.abs(dx));
  });
  const up = (e) => {
    if (!drag) return;
    stick.classList.remove('drag');
    const wasClick = drag.moved < 6 && drag.axis !== 'y';
    drag = null;
    if (wasClick) {
      const c = e.target.closest?.('.st-card');
      if (c) return open(cards.find((x) => x.el === c));
    }
    // throw, then settle on the nearest card
    const step = cw + gap;
    const land = off + vel * 18;
    target = Math.round((land - W / 2 + cw / 2) / step) * step + W / 2 - cw / 2;
  };
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
  const nudge = (dir) => {
    const step = cw + gap;
    target = Math.round(((target ?? off) - W / 2 + cw / 2) / step) * step + W / 2 - cw / 2 + dir * step;
    vel = dir * 8;
    whoosh(0.5, 0.08);
  };
  $('.st-prev', sec).addEventListener('click', () => nudge(1));
  $('.st-next', sec).addEventListener('click', () => nudge(-1));
  sec.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      off -= e.deltaX;
      vel = -e.deltaX * 0.5;
      target = null;
    }
  });

  // smoke puffs and tyre marks
  const puffs = [];
  const marks = [];
  let mid = -1;
  let last = performance.now();
  let visible = false;
  new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(sec);

  function frame(now) {
    requestAnimationFrame(frame);
    if (!visible) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!W) layout();
    if (!drag) {
      if (target !== null) {
        const d = target - off;
        vel = lerp(vel, d * 0.12, 0.3);
        if (Math.abs(d) < 0.5 && Math.abs(vel) < 0.2) target = null;
      } else vel *= 0.92;
      off += vel;
    } else vel *= 0.85;
    if (reducedMotion) vel = 0;

    const step = cw + gap;
    let best = Infinity;
    let bestCard = null;
    for (const c of cards) {
      let x = (((c.i * step + off) % total) + total) % total - step;
      c.x = x;
      const cx = x + cw / 2;
      c.y = roadY(cx) - ch + ch * 0.06;
      // a spring per card: the faster you throw, the further the tail swings out
      const want = clamp(-vel * 0.9, -38, 38);
      const acc = (want - c.ang) * c.k - c.vel * c.damp;
      c.vel += acc * dt;
      c.ang += c.vel * dt;
      const tilt = clamp(Math.atan2(roadY(cx + 10) - roadY(cx - 10), 20) * 57.3 * 0.6, -10, 10);
      c.el.style.transform = `translate3d(${x}px, ${c.y}px, 0) rotate(${(tilt + c.ang * 0.5).toFixed(2)}deg)`;
      const dm = Math.abs(cx - W / 2);
      if (dm < best) {
        best = dm;
        bestCard = c;
      }
      // smoke from the swinging tails
      if (Math.abs(vel) > 6 && Math.random() < 0.5 && !reducedMotion) {
        const tailX = cx - Math.sin((c.ang * Math.PI) / 180) * cw * 0.8;
        puffs.push({ x: tailX, y: c.y + ch, r: 10 + Math.random() * 14, a: 0.24, vx: -vel * 0.15 + (Math.random() - 0.5), vy: -0.4 - Math.random() * 0.6 });
        if (Math.random() < 0.15) marks.push({ x: tailX, y: roadY(tailX) + 20 + (Math.random() - 0.5) * 30, w: Math.min(120, Math.abs(vel) * 6), a: 0.35, dir: Math.sign(vel) });
      }
    }
    if (bestCard && bestCard.i !== mid) {
      mid = bestCard.i;
      gsap.to(sec, { backgroundColor: tintPurple(bestCard.color), duration: 0.8, overwrite: true });
    }
    if (Math.abs(vel) > 14 && Math.random() < 0.04) tyre(0.5, 0.08);

    // draw smoke and marks
    sg.clearRect(0, 0, W, H);
    for (let i = marks.length - 1; i >= 0; i--) {
      const m = marks[i];
      m.x += vel;
      m.a -= dt * 0.08;
      if (m.a <= 0) {
        marks.splice(i, 1);
        continue;
      }
      sg.strokeStyle = `rgba(0,0,0,${m.a})`;
      sg.lineWidth = 5;
      sg.beginPath();
      sg.moveTo(m.x, m.y);
      sg.quadraticCurveTo(m.x - m.dir * m.w * 0.5, m.y - 12, m.x - m.dir * m.w, m.y + 4);
      sg.stroke();
    }
    for (let i = puffs.length - 1; i >= 0; i--) {
      const p = puffs[i];
      p.x += p.vx;
      p.y += p.vy;
      p.r += dt * 40;
      p.a -= dt * 0.18;
      if (p.a <= 0) {
        puffs.splice(i, 1);
        continue;
      }
      const grd = sg.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
      grd.addColorStop(0, `rgba(230,232,236,${p.a})`);
      grd.addColorStop(1, 'rgba(230,232,236,0)');
      sg.fillStyle = grd;
      sg.fillRect(p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
    }
    if (puffs.length > 300) puffs.splice(0, puffs.length - 300);
  }
  requestAnimationFrame(() => {
    layout();
    off = W / 2 - cw / 2 - (cw + gap) * 2;
    requestAnimationFrame(frame);
  });

  // ------------------------------------------------ open a picture full screen
  const dlg = $('.viewer');
  const vimg = $('img', dlg);
  const fx = $('.viewer-fx', dlg);
  const fg = fx.getContext('2d');
  let fxOn = false;
  let vIdx = 0;
  function fill(s) {
    vimg.src = `${BASE}${s.f}.webp`;
    vimg.alt = `${s.car}: ${s.title}`;
    $('.viewer-cap h3', dlg).textContent = s.title;
    $('.viewer-cap .tx', dlg).textContent = s.text;
    $('.viewer-cap .by', dlg).textContent = `Mahindra ${s.car}, ${s.where}. Picture generated with Kling AI.`;
  }
  function step(d) {
    vIdx = (vIdx + d + STUNTS.length) % STUNTS.length;
    const tl = gsap.timeline();
    tl.to([vimg, $('.viewer-cap', dlg)], { autoAlpha: 0, x: -d * 40, duration: 0.25, ease: 'power2.in' })
      .add(() => fill(STUNTS[vIdx]))
      .fromTo([vimg, $('.viewer-cap', dlg)], { autoAlpha: 0, x: d * 40 }, { autoAlpha: 1, x: 0, duration: 0.5, ease: 'expo.out' });
    whoosh(0.5, 0.15);
  }
  $('.viewer-prev', dlg).addEventListener('click', () => step(-1));
  $('.viewer-next', dlg).addEventListener('click', () => step(1));
  dlg.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') step(-1);
    if (e.key === 'ArrowRight') step(1);
  });
  function open(c) {
    const s = c.s;
    vIdx = Math.max(0, STUNTS.indexOf(s));
    fill(s);
    const vv = $('video', dlg);
    vv.hidden = true;
    window.__lenis?.stop();
    dlg.showModal();
    const r = c.el.getBoundingClientRect();
    gsap.fromTo(
      dlg,
      { clipPath: `inset(${r.top}px ${innerWidth - r.right}px ${innerHeight - r.bottom}px ${r.left}px)` },
      { clipPath: 'inset(0px 0px 0px 0px)', duration: 0.9, ease: 'expo.inOut' },
    );
    gsap.fromTo($('.viewer-cap', dlg), { y: 30, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.8, delay: 0.5, ease: 'expo.out' });
    whoosh(0.9, 0.25);
    fxOn = true;
    runFx();
  }
  function close() {
    fxOn = false;
    const vv = $('video', dlg);
    vv.pause();
    vv.removeAttribute('src');
    vv.load();
    gsap.to(dlg, {
      autoAlpha: 0,
      duration: 0.4,
      onComplete: () => {
        dlg.close();
        gsap.set(dlg, { autoAlpha: 1 });
        window.__lenis?.start();
      },
    });
  }
  $('.viewer-close', dlg).addEventListener('click', close);
  dlg.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });
  dlg.addEventListener('pointermove', (e) => {
    const x = e.clientX / innerWidth - 0.5;
    const y = e.clientY / innerHeight - 0.5;
    gsap.to(vimg, { xPercent: -x * 2, yPercent: -y * 2, duration: 1.2, ease: 'power3.out' });
  });
  function runFx() {
    const P = [];
    const tick = () => {
      if (!fxOn) return;
      requestAnimationFrame(tick);
      fx.width !== innerWidth && ((fx.width = innerWidth), (fx.height = innerHeight));
      fg.clearRect(0, 0, fx.width, fx.height);
      if (P.length < 70 && !reducedMotion) P.push({ x: Math.random() * fx.width, y: fx.height + 40, r: 40 + Math.random() * 80, a: 0, vx: (Math.random() - 0.3) * 0.6, vy: -0.3 - Math.random() * 0.5 });
      for (const p of P) {
        p.x += p.vx;
        p.y += p.vy;
        p.a = Math.min(0.09, p.a + 0.002);
        if (p.y < fx.height * 0.4) p.a *= 0.97;
        const g = fg.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
        g.addColorStop(0, `rgba(235,235,240,${p.a})`);
        g.addColorStop(1, 'rgba(235,235,240,0)');
        fg.fillStyle = g;
        fg.fillRect(p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
        if (p.a < 0.002 && p.y < fx.height * 0.4) Object.assign(p, { y: fx.height + 40, a: 0, x: Math.random() * fx.width });
      }
    };
    tick();
  }
}

// the room's purple, nudged a fifth of the way towards the photo's own colour
function tintPurple(hex) {
  const n = parseInt(hex.slice(1), 16);
  const base = [84, 62, 150];
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const m = base.map((v, j) => Math.round(v * 0.8 + c[j] * 0.2));
  return `rgb(${m.join(',')})`;
}
