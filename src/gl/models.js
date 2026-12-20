// Which cars have a real 3D model: public/models/cars.json, written by tools/models/pack.mjs.
// Kept apart from car3d.js so checking costs nothing until a model is actually shown.
const BASE = import.meta.env.BASE_URL;
let list = null;

/** { id: { file, bytes, credit } } */
export function modelList() {
  list ??= fetch(`${BASE}models/cars.json`, { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({}));
  return list;
}

export async function hasModel(id) {
  return Boolean((await modelList())[id]);
}
