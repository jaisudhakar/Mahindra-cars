import './styles/main.css';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { initStage, renderFrame, hasWebGL, reducedMotion, releaseQueue, bump as bumpRoom } from './gl/stage.js';
import { preloadCars } from './gl/sprite.js';
import { preloader, header, splitText, magnetic, initCursor } from './ui.js';
import { initShowroom } from './sections/showroom.js';
import { initStudio } from './sections/studio.js';
import { initMove } from './sections/move.js';
import { initRace } from './sections/race.js';
import { initTunnel } from './sections/tunnel.js';
import { initStunts } from './sections/stunts.js';
import { initFilms } from './sections/films.js';
import { initAllSeven } from './sections/allseven.js';
import { initBook } from './sections/book.js';
import { initEnd } from './sections/end.js';

gsap.registerPlugin(ScrollTrigger);
history.scrollRestoration = 'manual';
scrollTo(0, 0);

const lenis = new Lenis({ lerp: reducedMotion ? 1 : 0.1, wheelMultiplier: 1.15, touchMultiplier: 1.4, syncTouch: false });
lenis.stop();
lenis.on('scroll', ScrollTrigger.update);
gsap.ticker.add((t) => {
  lenis.raf(t * 1000);
  renderFrame();
});
gsap.ticker.lagSmoothing(0);
window.__lenis = lenis;

const gl = hasWebGL();
if (gl) initStage(document.getElementById('gl'));
else document.documentElement.classList.add('no-webgl');

// wait for the display font, then the pictures; the preloader shows real progress
let hall = null;
const loadAll = async (progress) => {
  let done = 0;
  const total = 7 * 3 * 2 + 3;
  const bump = () => progress(++done / total);
  await document.fonts.load('800 100px "Archivo Variable"').catch(() => {});
  bump();
  await preloadCars(['tq', 'side', 'top'], bump).catch((e) => console.warn(e));
  // the hall is the first thing seen: wait for it, but never for more than a few seconds
  if (hall) await Promise.race([hall.ready, new Promise((r) => setTimeout(r, 3500))]);
  bump();
  bump();
};

header(lenis);
initCursor();
initStudio(lenis);
if (gl) {
  hall = initShowroom(lenis);
  initTunnel();
  initEnd();
  initAllSeven();
}
initMove();
initRace();
initStunts();
initFilms();
initBook();

preloader(loadAll).then(() => {
  lenis.start();
  // the other rooms are built now, a little each frame, nearest first
  if (gl) {
    releaseQueue();
    for (const id of ['tunnel', 'allseven', 'end']) {
      const el = document.getElementById(id);
      if (el) ScrollTrigger.create({ trigger: el, start: 'top bottom+=150%', once: true, onEnter: () => bumpRoom(id) });
    }
  }
  splitText();
  magnetic();
  document.querySelector('#showroom .split')?.classList.add('in');
  ScrollTrigger.refresh();
});
