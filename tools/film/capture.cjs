// Renders the showroom walk-through to a film that the page plays as you scroll.
//
//   npm run dev                                   # in one terminal
//   node tools/film/capture.cjs [url]             # needs Playwright and ffmpeg
//
// Opens the page with ?capture=showroom, draws the hall at 30 positions per stop (outside, the
// door, the seven cars, the far wall) and encodes two films into public/video/:
//   showroom_wide.mp4      1600 x 900, for screens wider than tall
//   showroom_portrait.mp4   720 x 1280, for phones held upright
// A key frame every 4 frames, so the browser can jump to any point almost instantly while scrolling.
const { chromium, devices } = require('playwright');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const URL = (process.argv[2] || 'http://127.0.0.1:5173/') + '?capture=showroom';
const OUT = path.join(__dirname, '..', '..', 'public', 'video');
const PER_STOP = 30;
const STOPS = 10;
const FILMS = [
  { name: 'showroom_wide', w: 1600, h: 900, ctx: { viewport: { width: 1600, height: 900 } }, crf: 28 },
  { name: 'showroom_portrait', w: 720, h: 1280, ctx: { ...devices['iPhone 13'], viewport: { width: 390, height: 693 } }, crf: 28 },
];

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  for (const f of FILMS) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), f.name + '-'));
    const ctx = await browser.newContext(f.ctx);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.error('page error:', e.message));
    await page.goto(URL);
    await page.waitForFunction(() => window.__srReady, null, { timeout: 120000 });
    await page.evaluate(() => window.__srReady);
    // let the car pictures arrive
    await page.waitForTimeout(8000);
    await page.evaluate(([w, h]) => window.__srFrame(0, w, h), [f.w, f.h]);
    const n = (STOPS - 1) * PER_STOP + 1;
    const t0 = Date.now();
    for (let i = 0; i < n; i++) {
      const s = i / PER_STOP;
      const url = await page.evaluate(([s, w, h]) => window.__srFrame(s, w, h), [s, f.w, f.h]);
      fs.writeFileSync(path.join(dir, `f${String(i).padStart(4, '0')}.jpg`), Buffer.from(url.split(',')[1], 'base64'));
      if (i % 30 === 0) console.log(`${f.name}: frame ${i + 1}/${n} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    }
    await ctx.close();
    const mp4 = path.join(OUT, f.name + '.mp4');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '30', '-i', path.join(dir, 'f%04d.jpg'), '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', String(f.crf), '-g', '4', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4]);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(dir, 'f0000.jpg'), '-c:v', 'libwebp', '-quality', '80', path.join(OUT, f.name + '.webp')]);
    console.log(`${mp4}: ${(fs.statSync(mp4).size / 1048576).toFixed(2)} MB`);
    fs.rmSync(dir, { recursive: true, force: true });
  }
  await browser.close();
})();
