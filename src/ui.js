// Page-wide pieces: preloader, header, menu, cursor, split text, magnetic buttons, swatches, odometer.
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { store } from './store.js';
import { reducedMotion, isTouch } from './gl/stage.js';
import { whoosh, tick } from './audio.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => t * t * (3 - 2 * t);

// ---------------------------------------------------------------- preloader
export function preloader(loadAll) {
  const el = $('#preloader');
  const fill = $('.pl-word', el);
  const pct = $('.pl-pct', el);
  const paths = $$('.pl-mark path', el);
  for (const p of paths) {
    const l = p.getTotalLength();
    p.style.strokeDasharray = l;
    p.style.strokeDashoffset = l;
  }
  let shown = 0;
  let target = 0;
  let finished = false;
  let resolveDone;
  const done = new Promise((r) => (resolveDone = r));

  let last = performance.now();
  const draw = () => {
    // eased by elapsed time, not by frames, so a slow frame can't hold the number at 98
    const now = performance.now();
    const dt = Math.min(0.5, (now - last) / 1000);
    last = now;
    shown += (target - shown) * (1 - Math.exp(-dt * 7));
    if (target >= 1) shown = Math.min(1, shown + dt * 1.2);
    fill.style.setProperty('--p', `${(shown * 100).toFixed(1)}%`);
    pct.textContent = Math.round(shown * 100);
    paths.forEach((p, i) => {
      const local = clamp(shown * 1.4 - i * 0.2, 0, 1);
      p.style.strokeDashoffset = p.getTotalLength() * (1 - local);
    });
    if (shown < 1 && !finished) requestAnimationFrame(draw);
    else if (!finished) leave();
  };
  requestAnimationFrame(draw);

  const leave = () => {
    if (finished) return;
    finished = true;
    el.classList.add('done');
    document.body.classList.remove('is-loading');
    if (reducedMotion) {
      gsap.to(el, { autoAlpha: 0, duration: 0.4, onComplete: () => el.remove() });
      resolveDone();
      return;
    }
    // the mark flies to the header logo and parks there with a spring
    const mark = $('.pl-mark', el);
    const logo = $('.bar-logo svg');
    const a = mark.getBoundingClientRect();
    const b = logo.getBoundingClientRect();
    const tl = gsap.timeline({ onComplete: () => el.remove() });
    tl.to($('.pl-word', el), { yPercent: 60, autoAlpha: 0, duration: 0.5, ease: 'power3.in' }, 0)
      .to($('.pl-meta', el), { autoAlpha: 0, duration: 0.3 }, 0)
      .to($('.pl-skip', el), { autoAlpha: 0, duration: 0.3 }, 0)
      .to(
        mark,
        {
          x: b.left + b.width / 2 - (a.left + a.width / 2),
          y: b.top + b.height / 2 - (a.top + a.height / 2),
          scale: b.width / a.width,
          duration: 1.1,
          ease: 'elastic.out(1, 0.75)',
        },
        0.25,
      )
      .to($('.pl-sheet', el), { scaleY: 0, duration: 1.0, ease: 'expo.inOut' }, 0.35)
      .add(resolveDone, 0.7)
      .to(mark, { autoAlpha: 0, duration: 0.2 }, 1.25);
    whoosh(1.1, 0.3);
  };

  const skip = () => {
    target = 1;
    shown = 1;
    if (!finished) leave();
  };
  $('.pl-skip', el).addEventListener('click', skip);
  addEventListener('keydown', (e) => e.key === 'Escape' && skip(), { once: true });

  loadAll((p) => (target = Math.max(target, p))).then(() => (target = 1));
  // never hold anyone at the door for long
  setTimeout(() => (target = 1), 5000);
  setTimeout(skip, 6500);
  return done;
}

// ---------------------------------------------------------------- header
export function header(lenis) {
  const bar = $('.bar');
  const fill = $('.h-fill', bar);
  const links = $$('.bar-nav a', bar);
  const secs = $$('[data-theme]', document.querySelector('main')).concat($$('footer[data-theme]'));
  let lastY = 0;
  let hidden = false;
  fill.setAttribute('pathLength', '1');

  const update = () => {
    const y = scrollY;
    const max = document.documentElement.scrollHeight - innerHeight;
    fill.style.strokeDashoffset = 1 - clamp(y / max, 0, 1);
    const down = y > lastY + 2;
    const up = y < lastY - 2;
    if (down && y > 300 && !hidden && !document.body.classList.contains('menu-open')) {
      hidden = true;
      bar.classList.add('hide');
    } else if (up && hidden) {
      hidden = false;
      bar.classList.remove('hide');
    }
    lastY = y;
    // theme from the section under the bar
    const probe = 40;
    for (const s of secs) {
      const r = s.getBoundingClientRect();
      if (r.top <= probe && r.bottom > probe) {
        bar.dataset.theme = s.dataset.theme;
        const id = s.id;
        for (const a of links) a.classList.toggle('on', a.getAttribute('href') === '#' + id);
        break;
      }
    }
  };
  lenis.on('scroll', update);
  update();

  // anchor links scroll smoothly
  $$('a[href^="#"]').forEach((a) =>
    a.addEventListener('click', (e) => {
      const id = a.getAttribute('href');
      const t = id === '#top' ? 0 : $(id);
      if (t === null) return;
      e.preventDefault();
      closeMenu();
      lenis.scrollTo(t, { duration: 1.6, easing: (x) => 1 - Math.pow(1 - x, 4) });
    }),
  );

  // sound switch
  const sb = $('.bar-sound');
  sb.addEventListener('click', () => {
    const on = !store.get().sound;
    store.setSound(on);
    sb.setAttribute('aria-pressed', on);
    $('.lbl', sb).textContent = on ? 'Sound on' : 'Sound off';
    if (on) tick(0.2);
  });

  // menu: slats drop like shutters
  const btn = $('.bar-menu');
  const menu = $('#menu');
  const openMenu = () => {
    menu.hidden = false;
    document.body.classList.add('menu-open');
    btn.setAttribute('aria-expanded', 'true');
    lenis.stop();
    gsap.fromTo($$('.menu-slats i', menu), { scaleY: 0 }, { scaleY: 1, duration: 0.6, stagger: 0.04, ease: 'expo.out' });
    gsap.fromTo($$('.menu-nav a', menu), { y: 40, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.6, stagger: 0.05, delay: 0.15, ease: 'expo.out' });
  };
  function closeMenu() {
    if (menu.hidden) return;
    btn.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('menu-open');
    lenis.start();
    gsap.to($$('.menu-nav a', menu), { autoAlpha: 0, duration: 0.2 });
    gsap.to($$('.menu-slats i', menu), {
      scaleY: 0,
      transformOrigin: '50% 100%',
      duration: 0.45,
      stagger: 0.03,
      ease: 'expo.in',
      onComplete: () => {
        menu.hidden = true;
        gsap.set($$('.menu-slats i', menu), { transformOrigin: '50% 0' });
      },
    });
  }
  btn.addEventListener('click', () => (menu.hidden ? openMenu() : closeMenu()));
  addEventListener('keydown', (e) => e.key === 'Escape' && closeMenu());
}

// ---------------------------------------------------------------- split text reveals
export function splitText() {
  for (const el of $$('.split')) {
    if (el.dataset.done) continue;
    el.dataset.done = 1;
    let i = 0;
    const walk = (node) => {
      for (const n of [...node.childNodes]) {
        if (n.nodeType === 3) {
          const frag = document.createDocumentFragment();
          n.textContent.split(/(\s+)/).forEach((w) => {
            if (!w) return;
            if (/^\s+$/.test(w)) return frag.append(' ');
            const outer = document.createElement('span');
            outer.className = 'w';
            const inner = document.createElement('span');
            inner.textContent = w;
            outer.style.setProperty('--i', i++);
            outer.append(inner);
            frag.append(outer);
          });
          n.replaceWith(frag);
        } else if (n.nodeType === 1 && n.tagName !== 'BR') walk(n);
      }
    };
    walk(el);
    el.querySelectorAll('.w').forEach((w) => w.firstChild.style.setProperty('--i', w.style.getPropertyValue('--i')));
    el.querySelectorAll('.w > span').forEach((s) => (s.style.transitionDelay = `calc(${s.parentNode.style.getPropertyValue('--i')} * 60ms)`));
    ScrollTrigger.create({ trigger: el, start: 'top 88%', once: true, onEnter: () => el.classList.add('in') });
  }
}

// ---------------------------------------------------------------- magnetic buttons
export function magnetic() {
  if (isTouch || reducedMotion) return;
  for (const el of $$('.magnetic')) {
    const xTo = gsap.quickTo(el, 'x', { duration: 0.6, ease: 'elastic.out(1, 0.4)' });
    const yTo = gsap.quickTo(el, 'y', { duration: 0.6, ease: 'elastic.out(1, 0.4)' });
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      xTo((e.clientX - r.left - r.width / 2) * 0.28);
      yTo((e.clientY - r.top - r.height / 2) * 0.4);
    });
    el.addEventListener('pointerleave', () => {
      xTo(0);
      yTo(0);
    });
  }
}

// ---------------------------------------------------------------- cursor
export const cursor = {
  el: null,
  set(mode) {
    if (!this.el) return;
    this.el.className = mode || '';
  },
};
export function initCursor() {
  if (isTouch) return;
  const el = $('#cursor');
  cursor.el = el;
  const xTo = gsap.quickTo(el, 'x', { duration: 0.18, ease: 'power3' });
  const yTo = gsap.quickTo(el, 'y', { duration: 0.18, ease: 'power3' });
  addEventListener('pointermove', (e) => {
    el.classList.add('on');
    xTo(e.clientX);
    yTo(e.clientY);
  });
  document.documentElement.addEventListener('pointerleave', () => el.classList.remove('on'));
  document.addEventListener('pointerover', (e) => {
    const t = e.target.closest('[data-cursor], a, button, input, label');
    if (!t) return cursor.set('');
    cursor.set(t.dataset.cursor || 'link');
  });
}

// ---------------------------------------------------------------- swatches
export function swatches(container, car, { onPick, small = false } = {}) {
  container.innerHTML = '';
  const cur = store.get().paint[car.id];
  car.paints.forEach((p, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', i === cur);
    b.setAttribute('aria-label', p.name);
    b.title = p.name;
    b.style.setProperty('--c', p.color);
    if (small) b.style.width = b.style.height = '22px';
    b.addEventListener('click', () => {
      store.setPaint(car.id, i);
      tick(0.12);
      onPick?.(i);
    });
    container.append(b);
  });
}
// keep every swatch row in step with the store
store.on((e) => {
  if (e.type !== 'paint') return;
  for (const row of $$(`[data-swatch-car="${e.id}"]`))
    $$('.swatch', row).forEach((b, i) => b.setAttribute('aria-checked', i === e.index));
});

// ---------------------------------------------------------------- odometer
export function odometer(el, value) {
  const s = String(value);
  if (el.children.length !== s.length) {
    el.innerHTML = '';
    for (let i = 0; i < s.length; i++) {
      const d = document.createElement('span');
      d.className = 'd';
      const col = document.createElement('span');
      col.innerHTML = Array.from({ length: 20 }, (_, k) => `<i>${k % 10}</i>`).join('');
      d.append(col);
      el.append(d);
    }
  }
  [...el.children].forEach((d, i) => {
    const n = +s[i];
    const col = d.firstChild;
    const prev = +(col.dataset.n ?? 0);
    // always roll forward through ten more digits, like a real counter
    const to = n + 10;
    col.style.transition = 'none';
    col.style.transform = `translateY(-${prev}em)`;
    col.offsetWidth;
    col.style.transition = '';
    col.style.transitionDelay = `${i * 70}ms`;
    col.style.transform = `translateY(-${to}em)`;
    col.dataset.n = n;
  });
}
