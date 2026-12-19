// A white breath between the night hall and the race: the words arrive and the seven cars
// cross the page at different speeds, in whatever paint was picked upstairs.
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { CARS } from '../data/cars.js';
import { store } from '../store.js';
import { paintedCanvas } from '../gl/sprite.js';
import { $, $$ } from '../ui.js';
import { reducedMotion } from '../gl/stage.js';

export function initMove() {
  const sec = $('#move');
  const strip = $('.move-strip', sec);
  const words = $$('.move-words span', sec);
  const cars = CARS.map((c, i) => {
    const cv = document.createElement('canvas');
    cv.className = 'move-car';
    cv.style.position = 'absolute';
    cv.style.height = `${46 + (i % 3) * 18}%`;
    cv.style.top = `${[8, 52, 20, 60, 2, 44, 30][i]}%`;
    cv.style.width = 'auto';
    cv.style.filter = 'drop-shadow(0 24px 20px rgba(0,0,0,0.25))';
    cv.style.zIndex = i % 2 ? 3 : 1;
    strip.append(cv);
    const draw = () => paintedCanvas(c.id, 'side', store.get().paint[c.id], 900, cv);
    draw();
    return { c, cv, draw, speed: 0.75 + ((i * 37) % 10) / 16 };
  });
  store.on((e) => e.type === 'paint' && cars.find((x) => x.c.id === e.id)?.draw());

  if (reducedMotion) return;
  gsap.set(words, { yPercent: 110, autoAlpha: 0 });
  const tl = gsap.timeline({ scrollTrigger: { trigger: sec, start: 'top top', end: 'bottom bottom', scrub: 0.6 } });
  words.forEach((w, i) => tl.to(w, { yPercent: 0, autoAlpha: 1, duration: 0.18, ease: 'power3.out' }, i * 0.06));
  // the side photos face left, so they drive right to left
  cars.forEach((o, i) => {
    tl.fromTo(o.cv, { x: () => innerWidth * (1.1 + i * 0.12) }, { x: () => -innerWidth * (0.9 + o.speed * 0.5), ease: 'none', duration: 1 }, 0);
  });
  tl.to(words, { scale: 0.92, autoAlpha: 0.15, duration: 0.25, stagger: 0.02 }, 0.75);
  ScrollTrigger.addEventListener('refreshInit', () => tl.invalidate());
}
