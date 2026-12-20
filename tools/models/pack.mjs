// Shrink a converted car GLB for the web and register it with the site.
//
//   node tools/models/pack.mjs IN.glb --id be6 [--tex 1024] [--credit "Model by …, CC BY 4.0"]
//   node tools/models/pack.mjs IN.glb --decode OUT.glb     # only undo Draco (for convert_car.py)
//
// Writes public/models/<id>.glb (meshopt-compressed geometry, WebP textures) and adds the car
// to public/models/cars.json, which the site reads to know which cars have a 3D model.
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, textureCompress, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const opt = (k, d) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : d;
};
const src = args[0];
if (!src || src.startsWith('--')) {
  console.error('usage: node tools/models/pack.mjs IN.glb --id <car id> [--tex 1024] [--credit "…"]');
  process.exit(1);
}

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const deps = { 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder };
const decode = opt('--decode');
if (decode) {
  try {
    const draco3d = (await import('draco3dgltf')).default;
    deps['draco3d.decoder'] = await draco3d.createDecoderModule();
  } catch {
    console.warn('draco3dgltf is not installed; Draco files cannot be decoded (npm i -D draco3dgltf)');
  }
}
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies(deps);
const doc = await io.read(src);

if (decode) {
  for (const e of doc.getRoot().listExtensionsUsed()) {
    if (e.extensionName === 'KHR_draco_mesh_compression' || e.extensionName === 'EXT_meshopt_compression') e.dispose();
  }
  await io.write(decode, doc);
  console.log('decoded to', decode);
  process.exit(0);
}

const id = opt('--id');
if (!id) {
  console.error('--id is required');
  process.exit(1);
}
const tex = Number(opt('--tex', 1024));
await doc.transform(
  dedup(),
  prune(),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [tex, tex], quality: 82 }),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
);

const outDir = join(ROOT, 'public', 'models');
await mkdir(outDir, { recursive: true });
const out = join(outDir, `${id}.glb`);
await io.write(out, doc);
const size = (await stat(out)).size;

const listPath = join(outDir, 'cars.json');
let list = {};
try {
  list = JSON.parse(await readFile(listPath, 'utf8'));
} catch {}
const prev = list[id] || {};
list[id] = { file: `models/${id}.glb`, bytes: size, credit: opt('--credit', prev.credit || null) };
await writeFile(listPath, JSON.stringify(list, null, 2) + '\n');

const tris = doc
  .getRoot()
  .listMeshes()
  .flatMap((m) => m.listPrimitives())
  .reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);
console.log(`${out}: ${(size / 1048576).toFixed(2)} MB, ${Math.round(tris).toLocaleString('en-GB')} triangles`);
