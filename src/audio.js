// All sound is made in the browser with Web Audio: no sound files. Off until the visitor turns it on.
import { store } from './store.js';

let ctx = null;
let master = null;
let engine = null;

function ensure() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0;
  const comp = ctx.createDynamicsCompressor();
  master.connect(comp).connect(ctx.destination);
  return ctx;
}

store.on((e) => {
  if (e.type !== 'sound') return;
  if (e.on) {
    if (!ensure()) return;
    ctx.resume();
    master.gain.setTargetAtTime(0.7, ctx.currentTime, 0.1);
  } else if (ctx) {
    master.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
  }
});

const on = () => store.get().sound && ctx;

let noiseBuf = null;
function noise() {
  if (noiseBuf) return noiseBuf;
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return noiseBuf;
}

export function whoosh(len = 0.9, vol = 0.4) {
  if (!on()) return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noise();
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = 0.8;
  f.frequency.setValueAtTime(300, t);
  f.frequency.exponentialRampToValueAtTime(2400, t + len * 0.5);
  f.frequency.exponentialRampToValueAtTime(400, t + len);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + len * 0.45);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  src.connect(f).connect(g).connect(master);
  src.start(t);
  src.stop(t + len + 0.05);
}

export function clank(vol = 0.3, pitch = 1) {
  if (!on()) return;
  const t = ctx.currentTime;
  for (const [fr, d] of [
    [180 * pitch, 0.25],
    [530 * pitch, 0.12],
    [1250 * pitch, 0.06],
  ]) {
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = fr;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol * 0.3, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 2000;
    o.connect(f).connect(g).connect(master);
    o.start(t);
    o.stop(t + d + 0.02);
  }
}

export function tick(vol = 0.15) {
  if (!on()) return;
  const t = ctx.currentTime;
  const o = ctx.createOscillator();
  o.frequency.value = 1800;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + 0.05);
}

export function beep(fr = 880, len = 0.18, vol = 0.25) {
  if (!on()) return;
  const t = ctx.currentTime;
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.value = fr;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + len + 0.02);
}

export function tyre(len = 0.8, vol = 0.18) {
  if (!on()) return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noise();
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = 1600;
  f.Q.value = 6;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.05);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  src.connect(f).connect(g).connect(master);
  src.start(t);
  src.stop(t + len + 0.05);
}

/** A held engine note. setRpm(800..7000); stop() lets it die away. */
export function engineOn() {
  if (!on()) return null;
  if (engine) return engine;
  const t = ctx.currentTime;
  const o1 = ctx.createOscillator();
  const o2 = ctx.createOscillator();
  o1.type = 'sawtooth';
  o2.type = 'square';
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 600;
  f.Q.value = 4;
  const g = ctx.createGain();
  g.gain.value = 0.0001;
  g.gain.setTargetAtTime(0.12, t, 0.2);
  o1.connect(f);
  o2.connect(f);
  f.connect(g).connect(master);
  o1.start();
  o2.start();
  engine = {
    setRpm(rpm) {
      const now = ctx.currentTime;
      const fr = rpm / 20;
      o1.frequency.setTargetAtTime(fr, now, 0.05);
      o2.frequency.setTargetAtTime(fr * 0.5, now, 0.05);
      f.frequency.setTargetAtTime(300 + rpm * 0.35, now, 0.05);
      g.gain.setTargetAtTime(0.06 + (rpm / 7000) * 0.12, now, 0.05);
    },
    stop() {
      const now = ctx.currentTime;
      g.gain.setTargetAtTime(0.0001, now, 0.15);
      o1.stop(now + 0.8);
      o2.stop(now + 0.8);
      engine = null;
    },
  };
  return engine;
}
export const engineStop = () => engine?.stop();
