// Book a drive: pick a car and a paint, put your name on a pass. It is a demo: nothing is sent
// or stored. The pass can be saved as a picture.
import { gsap } from 'gsap';
import { CARS } from '../data/cars.js';
import { store } from '../store.js';
import { paintedCanvas, carImage } from '../gl/sprite.js';
import { $, $$, swatches } from '../ui.js';
import { whoosh, clank, tick, beep } from '../audio.js';

export function initBook() {
  const sec = $('#book');
  const carCv = $('.bk-car', sec);
  const reflCv = $('.bk-refl', sec);
  const names = $$('.bk-name', sec);
  const slash = $('.bk-slash', sec);
  const picker = $('.bk-picker', sec);
  const form = $('.bk-form', sec);
  const paints = $('.bk-paints', sec);
  const paintName = $('.bk-paint-name', sec);
  const days = $('.bk-days', sec);
  const dayName = $('.bk-day-name', sec);
  const cardName = $('.bk-card-name', sec);
  const cardVariant = $('.bk-card-variant', sec);
  const cardBay = $('.bk-card-bay', sec);
  const cardCar = $('.bk-card-car', sec);
  const passBox = $('.bk-pass', sec);
  let ci = 0;
  let day = 2;
  let busy = false;

  // seven picker cards with the side photo
  CARS.forEach((c, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'bk-pick';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', i === 0);
    b.innerHTML = `<img src="${carImage(c.id, 'side')}" alt="" loading="lazy" /><span>${c.name}</span>`;
    b.addEventListener('click', () => pick(i));
    picker.append(b);
  });

  // the next seven days
  const fmtDay = new Intl.DateTimeFormat('en-GB', { weekday: 'short' });
  const fmtMid = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'long' });
  const fmtLong = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  const dates = Array.from({ length: 7 }, (_, k) => {
    const d = new Date();
    d.setDate(d.getDate() + k + 1);
    return d;
  });
  const setDay = (k) => {
    day = k;
    $$('button', days).forEach((x, j) => x.setAttribute('aria-checked', j === k));
    dayName.textContent = fmtMid.format(dates[k]).replace(',', '');
  };
  dates.forEach((d, k) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.innerHTML = `${fmtDay.format(d)}<b class="tab">${d.getDate()}</b>`;
    b.addEventListener('click', () => {
      setDay(k);
      tick(0.1);
    });
    days.append(b);
  });
  setDay(day);

  async function drawCar() {
    const c = CARS[ci];
    const idx = store.get().paint[c.id];
    await Promise.all([paintedCanvas(c.id, 'tq', idx, 1600, carCv), paintedCanvas(c.id, 'side', idx, 900, cardCar)]);
    reflCv.width = carCv.width;
    reflCv.height = carCv.height;
    reflCv.getContext('2d').drawImage(carCv, 0, 0);
  }
  function setColours() {
    const c = CARS[ci];
    const p = store.paintOf(c);
    sec.style.setProperty('--pl', p.light);
    sec.style.setProperty('--pc', p.color);
    paintName.textContent = p.name;
  }
  function setStage() {
    const c = CARS[ci];
    setColours();
    names.forEach((n) => (n.innerHTML = `<span>${c.name}</span>`));
    cardName.innerHTML = `<span>${c.name}</span>`;
    fitNames();
    cardVariant.textContent = c.variant;
    cardBay.textContent = `Bay ${ci + 1}`;
    paints.dataset.swatchCar = c.id;
    swatches(paints, c);
  }

  // the giant name fills the space left of the card, and the card's name fits the card
  function fitNames() {
    const wide = innerWidth > 1100;
    const big = Math.min(300, innerWidth * 0.15);
    const avail = wide ? innerWidth * 0.67 - Math.min(480, innerWidth * 0.26) : innerWidth * 0.9;
    names.forEach((n) => {
      n.style.fontSize = `${big}px`;
      const w = n.firstElementChild.offsetWidth || 1;
      n.style.fontSize = `${Math.min(big, (big * avail) / w)}px`;
    });
    const cb = Math.min(86, Math.max(40, innerWidth * 0.044));
    cardName.style.fontSize = `${cb}px`;
    const cw = cardName.firstElementChild.offsetWidth || 1;
    const cavail = cardName.clientWidth || 1;
    cardName.style.fontSize = `${Math.min(cb, (cb * cavail) / cw)}px`;
  }
  addEventListener('resize', fitNames);
  document.fonts.load('800 100px "Archivo Variable"').then(fitNames).catch(() => {});

  async function pick(i, instant = false) {
    if (busy || (i === ci && !instant)) return;
    busy = true;
    $$('.bk-pick', picker).forEach((b, k) => b.setAttribute('aria-checked', k === i));
    if (!instant) {
      // the old car drives off, the stripe wipes back in behind the new one
      whoosh(0.8, 0.2);
      gsap.to(names, { yPercent: -12, autoAlpha: 0, duration: 0.4, ease: 'power2.in' });
      await gsap.to([carCv, reflCv], { xPercent: -130, duration: 0.55, ease: 'power3.in' });
      gsap.fromTo(slash, { scaleX: 0 }, { scaleX: 1, duration: 0.9, ease: 'expo.out' });
    }
    ci = i;
    setStage();
    await drawCar();
    gsap.fromTo(names, { yPercent: 14, autoAlpha: 0 }, { yPercent: 0, autoAlpha: 1, duration: 0.9, ease: 'expo.out' });
    gsap.fromTo(cardName, { y: 16, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.6, ease: 'expo.out' });
    gsap.fromTo(cardCar, { xPercent: 30, autoAlpha: 0 }, { xPercent: 0, autoAlpha: 1, duration: 0.8, ease: 'expo.out' });
    await gsap.fromTo([carCv, reflCv], { xPercent: 110 }, { xPercent: 0, duration: instant ? 0 : 1, ease: 'expo.out' });
    busy = false;
  }
  store.on((e) => {
    if (e.type === 'paint' && e.id === CARS[ci].id) {
      setColours();
      drawCar();
    }
  });
  pick(0, true);

  // make the pass
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = form.elements.who;
    const who = input.value.trim();
    const field = input.closest('.bk-field');
    if (!who) {
      field.classList.add('bad');
      gsap.fromTo(field, { x: -8 }, { x: 0, duration: 0.5, ease: 'elastic.out(1, 0.3)' });
      input.focus();
      beep(220, 0.2, 0.15);
      return;
    }
    field.classList.remove('bad');
    const c = CARS[ci];
    const paint = store.paintOf(c);
    $('.pass-car', passBox).textContent = c.name;
    $('.pass-who', passBox).textContent = `${who} · ${paint.name}`;
    $('.pass-day', passBox).textContent = fmtLong.format(dates[day]);
    $('.pass-code', passBox).textContent = `MHD-${c.id.toUpperCase().slice(0, 4)}-${String(Math.floor(Math.random() * 9000) + 1000)}`;
    await snapshot($('.pass-photo', passBox), c, paint);
    // the car flashes its lights and drives off; the form folds into the pass
    gsap.timeline().to(carCv, { filter: 'brightness(1.8) drop-shadow(0 30px 26px rgba(0,0,0,0.6))', duration: 0.08, yoyo: true, repeat: 3 }).to([carCv, reflCv], { xPercent: -170, duration: 0.9, ease: 'power3.in' }, '+=0.15');
    whoosh(1, 0.25);
    await gsap.to(form, { autoAlpha: 0, y: 20, duration: 0.35 });
    form.hidden = true;
    passBox.hidden = false;
    sec.classList.add('passed');
    const pass = $('.pass', passBox);
    gsap.set($('.pass-stub', passBox), { rotate: 0, y: 0, autoAlpha: 1 });
    gsap.fromTo(pass, { y: 60, rotateX: 35, autoAlpha: 0 }, { y: 0, rotateX: 0, autoAlpha: 1, duration: 0.9, ease: 'expo.out' });
    // stamp
    gsap.fromTo($('.pass-stamp', passBox), { scale: 2.4, autoAlpha: 0, rotate: -24 }, { scale: 1, autoAlpha: 1, rotate: -12, duration: 0.35, delay: 0.7, ease: 'power4.in', onComplete: () => clank(0.3, 0.6) });
    // the stub tears and drops away
    gsap.to($('.pass-stub', passBox), { rotate: 14, y: 30, autoAlpha: 0.0, duration: 0.8, delay: 1.5, ease: 'power2.in' });
  });

  $('.bk-reset', passBox).addEventListener('click', () => {
    passBox.hidden = true;
    form.hidden = false;
    sec.classList.remove('passed');
    gsap.fromTo(form, { autoAlpha: 0, y: 20 }, { autoAlpha: 1, y: 0, duration: 0.6, ease: 'expo.out' });
    gsap.fromTo([carCv, reflCv], { xPercent: 110 }, { xPercent: 0, duration: 1, ease: 'expo.out' });
    gsap.set(carCv, { filter: '' });
  });

  $('.bk-save', passBox).addEventListener('click', () => {
    const c = CARS[ci];
    const cv = document.createElement('canvas');
    cv.width = 1400;
    cv.height = 700;
    const g = cv.getContext('2d');
    g.fillStyle = '#eceef1';
    g.fillRect(0, 0, 1400, 700);
    g.drawImage($('.pass-photo', passBox), 40, 40, 820, 461);
    g.fillStyle = '#0a0c0f';
    g.font = '700 22px "Archivo Variable", sans-serif';
    g.fillText('DRIVE PASS · DEMO, NOT A BOOKING', 40, 560);
    g.font = '800 64px "Archivo Variable", sans-serif';
    if ('fontStretch' in g) g.fontStretch = 'ultra-expanded';
    g.fillText(c.name.toUpperCase(), 40, 630);
    g.font = '600 26px "Archivo Variable", sans-serif';
    g.fillText($('.pass-who', passBox).textContent, 900, 120);
    g.fillText($('.pass-day', passBox).textContent, 900, 160);
    g.fillText($('.pass-code', passBox).textContent, 900, 200);
    g.strokeStyle = '#e0241b';
    g.lineWidth = 5;
    g.save();
    g.translate(1080, 420);
    g.rotate(-0.2);
    g.strokeRect(-150, -50, 300, 100);
    g.fillStyle = '#e0241b';
    g.font = '800 30px "Archivo Variable", sans-serif';
    g.textAlign = 'center';
    g.fillText('DEMO PASS', 0, -6);
    g.fillText('NOT A BOOKING', 0, 32);
    g.restore();
    const a = document.createElement('a');
    a.download = `drive-pass-${c.id}.png`;
    a.href = cv.toDataURL('image/png');
    a.click();
    tick(0.15);
  });
}

// the photo on the pass: the light wall, the slash and the car, drawn fresh
async function snapshot(cv, car, paint) {
  cv.width = 960;
  cv.height = 540;
  const g = cv.getContext('2d');
  g.fillStyle = '#101318';
  g.fillRect(0, 0, 960, 540);
  for (let x = 0; x < 960; x += 30) {
    g.fillStyle = '#1b1e24';
    g.fillRect(x, 0, 22, 400);
  }
  const grd = g.createRadialGradient(480, 260, 10, 480, 260, 520);
  grd.addColorStop(0, paint.light + 'cc');
  grd.addColorStop(1, paint.light + '00');
  g.globalCompositeOperation = 'screen';
  g.fillStyle = grd;
  g.fillRect(0, 0, 960, 400);
  g.beginPath();
  g.moveTo(380, 0);
  g.lineTo(520, 0);
  g.lineTo(360, 400);
  g.lineTo(220, 400);
  g.closePath();
  g.fillStyle = paint.light + '88';
  g.fill();
  g.globalCompositeOperation = 'source-over';
  g.font = '800 150px "Archivo Variable", sans-serif';
  if ('fontStretch' in g) g.fontStretch = 'ultra-expanded';
  g.textAlign = 'center';
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.fillText(car.name.toUpperCase(), 480, 250, 900);
  const fl = g.createLinearGradient(0, 400, 0, 540);
  fl.addColorStop(0, '#0b0d10');
  fl.addColorStop(1, '#040506');
  g.fillStyle = fl;
  g.fillRect(0, 400, 960, 140);
  const c = await paintedCanvas(car.id, 'side', store.get().paint[car.id], 800);
  const w = 780;
  const h = (c.height / c.width) * w;
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.7)';
  g.shadowBlur = 30;
  g.shadowOffsetY = 16;
  g.drawImage(c, 90, 470 - h, w, h);
  g.restore();
}
