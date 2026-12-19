// Small canvas textures made at runtime, so the site loads no image files for the 3D.
import * as THREE from 'three';

const canvas = (w, h) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};

let _shadow;
export function shadowTexture() {
  if (_shadow) return _shadow;
  const c = canvas(256, 256);
  const g = c.getContext('2d');
  // a soft rounded rectangle: blur by drawing many shrinking boxes
  for (let i = 0; i < 40; i++) {
    const t = i / 40;
    const inset = 18 + t * 70;
    g.fillStyle = `rgba(255,255,255,${0.035 + t * 0.02})`;
    const r = 60 - t * 40;
    roundRect(g, inset, inset * 0.9, 256 - inset * 2, 256 - inset * 1.8, r);
    g.fill();
  }
  _shadow = new THREE.CanvasTexture(c);
  return _shadow;
}

let _glow;
export function glowTexture() {
  if (_glow) return _glow;
  const c = canvas(128, 128);
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,255,255,0.45)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  _glow = new THREE.CanvasTexture(c);
  _glow.colorSpace = THREE.SRGBColorSpace;
  return _glow;
}

let _line;
// soft horizontal band: bright in the middle row, fading up and down (for glow strips)
export function bandTexture() {
  if (_line) return _line;
  const c = canvas(4, 64);
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, 64);
  grd.addColorStop(0, 'rgba(255,255,255,0)');
  grd.addColorStop(0.5, 'rgba(255,255,255,1)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 4, 64);
  _line = new THREE.CanvasTexture(c);
  return _line;
}

let _beam;
// a headlight pool on the ground: a cone that fades with distance
export function beamTexture() {
  if (_beam) return _beam;
  const c = canvas(128, 256);
  const g = c.getContext('2d');
  const img = g.createImageData(128, 256);
  for (let y = 0; y < 256; y++) {
    const v = y / 255; // 0 at the lamp
    const spread = 0.08 + v * 0.42;
    for (let x = 0; x < 128; x++) {
      const u = Math.abs(x / 127 - 0.5);
      const edge = Math.max(0, 1 - u / spread);
      const a = Math.pow(edge, 1.4) * Math.pow(1 - v, 1.3) * Math.min(1, v * 12);
      const i = (y * 128 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = a * 255;
    }
  }
  g.putImageData(img, 0, 0);
  _beam = new THREE.CanvasTexture(c);
  return _beam;
}

// big words drawn on a canvas, for walls and floors
export function textTexture(text, { w = 1024, h = 512, size = 300, color = '#fff', bg = null, weight = 800, stretch = 125, align = 'center', x = null, y = null, letter = 0 } = {}) {
  const c = canvas(w, h);
  const g = c.getContext('2d');
  if (bg) {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
  }
  g.fillStyle = color;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.font = `${weight} ${size}px "Archivo Variable", Archivo, sans-serif`;
  if ('fontStretch' in g) g.fontStretch = stretch >= 125 ? 'ultra-expanded' : 'expanded';
  if ('letterSpacing' in g) g.letterSpacing = `${letter}px`;
  // shrink to fit
  let m = g.measureText(text).width;
  if (m > w * 0.94) {
    const k = (w * 0.94) / m;
    g.font = `${weight} ${Math.floor(size * k)}px "Archivo Variable", Archivo, sans-serif`;
  }
  g.fillText(text, x ?? (align === 'center' ? w / 2 : align === 'left' ? w * 0.04 : w * 0.96), y ?? h / 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// vertical steel ribs, used on walls
export function ribTexture(base = '#15181c', rib = '#262a30', n = 16) {
  const c = canvas(256, 64);
  const g = c.getContext('2d');
  g.fillStyle = base;
  g.fillRect(0, 0, 256, 64);
  const step = 256 / n;
  for (let i = 0; i < n; i++) {
    const grd = g.createLinearGradient(i * step, 0, (i + 1) * step, 0);
    grd.addColorStop(0, rib);
    grd.addColorStop(0.5, base);
    grd.addColorStop(1, '#0a0c0e');
    g.fillStyle = grd;
    g.fillRect(i * step, 0, step, 64);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function roundRect(g, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

// a little noise for wet floors
let _noise;
export function noiseTexture() {
  if (_noise) return _noise;
  const c = canvas(256, 256);
  const g = c.getContext('2d');
  const img = g.createImageData(256, 256);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random() * 255;
    img.data[i] = v;
    img.data[i + 1] = Math.random() * 255;
    img.data[i + 2] = Math.random() * 255;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  _noise = new THREE.CanvasTexture(c);
  _noise.wrapS = _noise.wrapT = THREE.RepeatWrapping;
  return _noise;
}
