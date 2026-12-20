"""Turn a bought car model into a clean, web-sized GLB for the showroom.

Run it with Blender's Python: Blender 4.2 or newer, or the `bpy` module from PyPI.

    blender -b -P tools/models/convert_car.py -- IN OUT --id be6
    python tools/models/convert_car.py IN OUT --id be6          # with `pip install bpy`

IN can be .fbx, .obj, .glb/.gltf, .blend, .stl or .usd*. Draco-compressed GLB files must be
decompressed first (tools/models/pack.mjs --decode does that).

What it does, in order:
  1. Imports the file and bakes every part to a plain mesh: modifiers applied, parents cleared.
  2. Drops cameras, lights, hidden parts and studio floors.
  3. Turns the car so it is long along X with its nose at +X and its roof up (+Z in Blender,
     +Y in the GLB), scales it to the real length and stands it on the ground.
  4. Finds the four wheels (by name, or else by shape), joins each into one node named
     wheel_FL / wheel_FR / wheel_RL / wheel_RR with its pivot on the axle, so they can spin.
  5. Gives the key materials fixed names the site looks for: paint, glass, light_front,
     light_rear, tyre, chrome. Everything else keeps its own material.
  6. Simplifies the meshes to a triangle budget and shrinks big textures.
  7. Exports a GLB and writes OUT.report.json with what it found, so it can be checked.

Options:
  --length M        real length in metres (default: read from src/data/cars.js for --id)
  --front AXIS      where the nose points in the file: +x -x +y -y (default: guessed)
  --rotate X,Y,Z    extra rotation in degrees, applied first, for files that lie on their side
  --tris N          triangle budget for the whole car (default 180000)
  --tex N           largest texture side in pixels (default 2048; pack.mjs shrinks further)
  --drop-interior   remove seats, dashboard and the like (they are mostly hidden by glass)
  --keep-wheels     use the file's wheels as they are, without looking for them
"""

import argparse
import json
import math
import os
import re
import sys

import bpy  # noqa: I001 (bpy first: it makes bmesh importable)
import bmesh
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))

WHEEL_RE = re.compile(r'(wheel|whl|tyre|tire|rim\b|rims|_rim|rim_|hub|disc|disk|rotor|lug|nut|bolt|spoke|felge|reifen|rueda|llanta)')
NOT_WHEEL_RE = re.compile(r'(steer|spare|caliper|arch|fender|wheelhouse|wheel_house|liner|mudflap|mud_flap|well)')
INTERIOR_RE = re.compile(r'(interior|seat|dash|steer|carpet|pedal|console|cabin|headliner|door_?panel|gear|shifter|belt|airbag|speaker|cockpit|instrument|inner)')
GROUND_RE = re.compile(r'(ground|floor|plane|backdrop|shadow|studio|platform|turntable|cyclo)')
FRONT_RE = re.compile(r'(head|front|grill|grille|bonnet|hood|windshield|windscreen|drl|_f\b|\bf_|_fl\b|_fr\b|\bfl\b|\bfr\b|wiper)')
REAR_RE = re.compile(r'(tail|rear|back|boot|trunk|tailgate|exhaust|licen|_r\b|\br_|_rl\b|_rr\b|\brl\b|\brr\b|stop|reverse)')

GLASS_RE = re.compile(r'(glass|window|windshield|windscreen|glas\b|vidrio|transparent|crystal)')
LIGHT_RE = re.compile(r'(light|lamp|led|drl|indicator|turn_?signal|blinker|projector|reflector|lens)')
HEAD_RE = re.compile(r'(head|front|drl|projector|fog)')
TAIL_RE = re.compile(r'(tail|rear|brake|stop|reverse|red)')
TYRE_RE = re.compile(r'(tyre|tire|rubber|reifen)')
CHROME_RE = re.compile(r'(chrome|chrom|mirror_?finish|polished)')
PAINT_RE = re.compile(r'(paint|carpaint|car_paint|body|bodywork|exterior|color|colour|lack|shell)')


def log(*a):
    print('[convert]', *a, flush=True)


def parse_args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    p = argparse.ArgumentParser(description='Convert a car model to a web GLB')
    p.add_argument('src')
    p.add_argument('out')
    p.add_argument('--id', required=True)
    p.add_argument('--length', type=float)
    p.add_argument('--front', choices=['+x', '-x', '+y', '-y'])
    p.add_argument('--rotate', default='')
    p.add_argument('--tris', type=int, default=180000)
    p.add_argument('--tex', type=int, default=2048)
    p.add_argument('--drop-interior', action='store_true')
    p.add_argument('--keep-wheels', action='store_true')
    return p.parse_args(argv)


def car_length(car_id):
    src = open(os.path.join(ROOT, 'src', 'data', 'cars.js'), encoding='utf-8').read()
    m = re.search(r"id:\s*'%s'.*?dims:\s*\{\s*L:\s*([\d.]+)" % re.escape(car_id), src, re.S)
    if not m:
        raise SystemExit(f'No car with id {car_id!r} in src/data/cars.js; pass --length')
    return float(m.group(1))


# ---------------------------------------------------------------- import

def import_file(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    ext = os.path.splitext(path)[1].lower()
    if ext == '.blend':
        with bpy.data.libraries.load(path, link=False) as (src, dst):
            dst.objects = list(src.objects)
        for o in dst.objects:
            if o is not None:
                bpy.context.scene.collection.objects.link(o)
    elif ext == '.fbx':
        bpy.ops.import_scene.fbx(filepath=path)
    elif ext == '.obj':
        bpy.ops.wm.obj_import(filepath=path)
    elif ext in ('.glb', '.gltf'):
        bpy.ops.import_scene.gltf(filepath=path)
    elif ext == '.stl':
        bpy.ops.wm.stl_import(filepath=path)
    elif ext in ('.usd', '.usda', '.usdc', '.usdz'):
        bpy.ops.wm.usd_import(filepath=path)
    else:
        raise SystemExit(f'Cannot read {ext} files')


def tags_of(o):
    names = []
    p = o
    while p is not None:
        names.append(p.name)
        p = p.parent
    if o.type == 'MESH':
        names += [m.name for m in o.data.materials if m]
    return ' '.join(names).lower().replace('.', '_').replace('-', '_').replace(' ', '_') + ' '


def hidden(o):
    p = o
    while p is not None:
        if p.hide_render:
            return True
        p = p.parent
    return False


def bake():
    """Every visible geometric object becomes a plain mesh in world space."""
    dg = bpy.context.evaluated_depsgraph_get()
    for o in bpy.data.objects:
        for m in getattr(o, 'modifiers', []):
            if m.type == 'SUBSURF':
                m.levels = min(m.levels, 1)
                m.render_levels = min(m.render_levels, 1)
    dg.update()
    out = []
    for o in list(bpy.data.objects):
        if o.type not in ('MESH', 'CURVE', 'SURFACE', 'META', 'FONT') or hidden(o):
            continue
        me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
        if not me.polygons:
            bpy.data.meshes.remove(me)
            continue
        for i, slot in enumerate(o.material_slots):
            if slot.link == 'OBJECT' and slot.material and i < len(me.materials):
                me.materials[i] = slot.material
        me.transform(o.matrix_world)
        out.append((o.name, tags_of(o), me))
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    objs = []
    for name, tags, me in out:
        ob = bpy.data.objects.new(name, me)
        ob['tags'] = tags
        bpy.context.scene.collection.objects.link(ob)
        objs.append(ob)
    return objs


def bbox(objs):
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        for v in o.data.vertices:
            lo = Vector(map(min, lo, v.co))
            hi = Vector(map(max, hi, v.co))
    return lo, hi


def obox(o):
    xs = [v.co for v in o.data.vertices]
    lo = Vector((min(c.x for c in xs), min(c.y for c in xs), min(c.z for c in xs)))
    hi = Vector((max(c.x for c in xs), max(c.y for c in xs), max(c.z for c in xs)))
    return lo, hi


def drop_floors(objs):
    solid = []
    flat = []
    for o in objs:
        lo, hi = obox(o)
        ext = hi - lo
        is_flat = ext.z < 0.01 * max(ext.x, ext.y, 1e-9)
        (flat if is_flat else solid).append((o, lo, hi))
    lo, hi = bbox([o for o, _, _ in solid]) if solid else (Vector(), Vector())
    span = hi - lo
    keep = [o for o, _, _ in solid]
    dropped = []
    for o, olo, ohi in flat:
        e = ohi - olo
        big = e.x > span.x * 1.3 or e.y > span.y * 1.3
        low = olo.z <= lo.z + 0.02 * span.z
        if (GROUND_RE.search(o['tags']) and low) or (big and low):
            dropped.append(o.name)
            bpy.data.objects.remove(o, do_unlink=True)
        else:
            keep.append(o)
    return keep, dropped


# ---------------------------------------------------------------- orientation

def transform_all(objs, mat):
    for o in objs:
        o.data.transform(mat)
        o.data.update()


def orient(objs, front_arg, rot_arg, length):
    if rot_arg:
        rx, ry, rz = (math.radians(float(v)) for v in rot_arg.split(','))
        transform_all(objs, Matrix.Rotation(rz, 4, 'Z') @ Matrix.Rotation(ry, 4, 'Y') @ Matrix.Rotation(rx, 4, 'X'))
    lo, hi = bbox(objs)
    ext = hi - lo
    axis = 'x' if ext.x >= ext.y else 'y'
    guess = None
    confidence = 'given'
    if front_arg:
        front = front_arg
    else:
        # where do the front-ish and rear-ish parts sit along the long axis?
        k = 0 if axis == 'x' else 1
        mid = (lo[k] + hi[k]) / 2
        f, r = [], []
        for o in objs:
            t = o['tags']
            c = sum((v.co[k] for v in o.data.vertices), 0.0) / max(1, len(o.data.vertices))
            if FRONT_RE.search(t) and not REAR_RE.search(t):
                f.append(c)
            elif REAR_RE.search(t) and not FRONT_RE.search(t):
                r.append(c)
        if f or r:
            score = (sum(f) / len(f) - mid if f else 0) - (sum(r) / len(r) - mid if r else 0)
            guess = '+' if score >= 0 else '-'
            confidence = f'{len(f)} front and {len(r)} rear parts by name'
        else:
            guess = '+'
            confidence = 'no clue in the names: check it and pass --front'
        front = guess + axis
    angle = {'+x': 0, '-x': math.pi, '+y': -math.pi / 2, '-y': math.pi / 2}[front]
    transform_all(objs, Matrix.Rotation(angle, 4, 'Z'))
    lo, hi = bbox(objs)
    s = length / (hi.x - lo.x)
    c = (lo + hi) / 2
    transform_all(objs, Matrix.Scale(s, 4) @ Matrix.Translation(Vector((-c.x, -c.y, -lo.z))))
    return {'front_in_file': front, 'front_guess': confidence, 'scale': s}


# ---------------------------------------------------------------- wheels

def centre(o):
    lo, hi = obox(o)
    return (lo + hi) / 2, lo, hi


def quadrant(c):
    return ('F' if c.x > 0 else 'R') + ('L' if c.y > 0 else 'R')


def split_loose(o):
    """Split one object into its loose parts; returns the new objects."""
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.separate(type='LOOSE')
    bpy.ops.object.mode_set(mode='OBJECT')
    parts = [x for x in bpy.context.selected_objects]
    for x in parts:
        x['tags'] = o['tags'] if 'tags' in o else ''
    return parts


def find_wheels(objs, dims):
    L, W, H = dims
    groups = {q: [] for q in ('FL', 'FR', 'RL', 'RR')}
    how = 'names'
    for o in objs:
        t = o['tags']
        if not WHEEL_RE.search(t) or NOT_WHEEL_RE.search(t):
            continue
        c, lo, hi = centre(o)
        if hi.z > H * 0.62 or abs(c.x) < L * 0.15 or abs(c.y) < W * 0.2:
            continue  # spare wheel, steering wheel or something in the middle
        # a single object spanning two corners is not one wheel
        if (lo.x < 0 < hi.x) or (lo.y < 0 < hi.y):
            continue
        groups[quadrant(c)].append(o)
    if all(groups.values()):
        return groups, how

    # by shape: tyres are round, sit on the ground and live in the four corners
    how = 'shape'
    groups = {q: [] for q in groups}
    pool = []
    for o in objs:
        lo, hi = obox(o)
        if lo.z < H * 0.05 and hi.z < H * 0.75:
            if (lo.x < 0 < hi.x) or (lo.y < 0 < hi.y):
                pool += split_loose(o)
            else:
                pool.append(o)
    objs[:] = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    tyres = {}
    for o in pool:
        c, lo, hi = centre(o)
        e = hi - lo
        round_ = abs(e.x - e.z) < 0.3 * max(e.x, e.z)
        if lo.z < H * 0.05 and round_ and H * 0.22 < e.z < H * 0.6 and e.y < W * 0.3 and abs(c.x) > L * 0.15 and abs(c.y) > W * 0.2:
            q = quadrant(c)
            if q not in tyres or e.z > tyres[q][1].z - tyres[q][0].z:
                tyres[q] = (lo, hi)
    for q, (tlo, thi) in tyres.items():
        tc = (tlo + thi) / 2
        r = (thi.z - tlo.z) / 2
        for o in objs:
            c, lo, hi = centre(o)
            if quadrant(c) != q or (lo.x < 0 < hi.x) or (lo.y < 0 < hi.y):
                continue
            inside = math.hypot(c.x - tc.x, c.z - tc.z) < r * 1.02 and abs(c.y - tc.y) < W * 0.16
            fits = (hi - lo).z <= (thi.z - tlo.z) * 1.02 and (hi - lo).x <= (thi.x - tlo.x) * 1.02
            if inside and fits and not NOT_WHEEL_RE.search(o['tags']):
                groups[q].append(o)
    return groups, how


def join(objs, name):
    if len(objs) == 1:
        objs[0].name = name
        return objs[0]
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name
    return o


def build_wheels(groups):
    out = {}
    for q, parts in groups.items():
        if not parts:
            continue
        w = join(parts, 'wheel_' + q)
        lo, hi = obox(w)
        # the axle: the middle of the tallest part's box (the tyre), across its width
        pivot = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, (lo.z + hi.z) / 2))
        w.data.transform(Matrix.Translation(-pivot))
        w.location = pivot
        w['radius'] = round((hi.z - lo.z) / 2, 4)
        w['front'] = q[0] == 'F'
        out[q] = w
    return out


# ---------------------------------------------------------------- materials

def principled(m):
    if not m or not m.node_tree:
        return None
    for n in m.node_tree.nodes:
        if n.type == 'BSDF_PRINCIPLED':
            return n
    return None


def is_seethrough(m):
    p = principled(m)
    if not p:
        return False
    alpha = p.inputs.get('Alpha')
    trans = p.inputs.get('Transmission Weight') or p.inputs.get('Transmission')
    return (alpha is not None and not alpha.is_linked and alpha.default_value < 0.9) or (
        trans is not None and not trans.is_linked and trans.default_value > 0.3)


def name_materials(body_objs, wheels):
    area = {}
    xs = {}
    for o in body_objs:
        me = o.data
        for poly in me.polygons:
            if poly.material_index >= len(me.materials):
                continue
            m = me.materials[poly.material_index]
            if not m:
                continue
            a = poly.area
            area[m.name] = area.get(m.name, 0) + a
            s = xs.setdefault(m.name, [0.0, 0.0])
            s[0] += poly.center.x * a
            s[1] += a
    roles = {}
    for name in area:
        m = bpy.data.materials[name]
        t = name.lower()
        mean_x = xs[name][0] / max(1e-9, xs[name][1])
        if INTERIOR_RE.search(t):
            continue
        if LIGHT_RE.search(t) or HEAD_RE.search(t) and 'lamp' in t:
            roles[name] = 'light_front' if (HEAD_RE.search(t) or (mean_x > 0 and not TAIL_RE.search(t))) else 'light_rear'
        elif GLASS_RE.search(t) or is_seethrough(m):
            roles[name] = 'glass'
        elif TYRE_RE.search(t):
            roles[name] = 'tyre'
        elif CHROME_RE.search(t):
            roles[name] = 'chrome'
    # the paint: a material called paint/body, or else the biggest exterior surface
    free = [n for n in area if n not in roles and not INTERIOR_RE.search(n.lower())]
    named = [n for n in free if PAINT_RE.search(n.lower())]
    pick = max(named or free, key=lambda n: area[n], default=None)
    if pick:
        roles[pick] = 'paint'
    for o in wheels.values():
        for m in o.data.materials:
            if m and m.name not in roles and TYRE_RE.search(m.name.lower()):
                roles[m.name] = 'tyre'
    counts = {}
    final = {}
    for name, role in roles.items():
        n = counts.get(role, 0)
        counts[role] = n + 1
        new = role if n == 0 else f'{role}_{n}'
        bpy.data.materials[name].name = new
        final[name] = new
    return final


# ---------------------------------------------------------------- weight

def tri_count(o):
    o.data.calc_loop_triangles()
    return len(o.data.loop_triangles)


def simplify(objs, budget):
    total = sum(tri_count(o) for o in objs)
    if total <= budget:
        return total, total
    dg = bpy.context.evaluated_depsgraph_get()
    # interiors and wheels can lose more than the body you look at
    weight = {o.name: (0.45 if INTERIOR_RE.search(o.get('tags', '')) else 1.0) for o in objs}
    weighted = sum(tri_count(o) * weight[o.name] for o in objs)
    base = budget / max(1, weighted)
    for o in objs:
        n = tri_count(o)
        ratio = min(1.0, base * weight[o.name])
        if n < 1500 or ratio > 0.97:
            continue
        target = n * ratio
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bm.to_mesh(o.data)
        bm.free()
        mod = o.modifiers.new('slim', 'DECIMATE')
        mod.decimate_type = 'COLLAPSE'
        mod.ratio = max(0.02, min(1.0, target / max(1, tri_count(o))))
        mod.use_collapse_triangulate = True
        dg.update()
        me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
        o.modifiers.remove(mod)
        old = o.data
        o.data = me
        bpy.data.meshes.remove(old)
        for p in me.polygons:
            p.use_smooth = True
        if hasattr(me, 'set_sharp_from_angle'):
            me.set_sharp_from_angle(angle=math.radians(38))
    return total, sum(tri_count(o) for o in objs)


def shrink_textures(limit):
    done = []
    for img in bpy.data.images:
        if img.type != 'IMAGE' or not img.has_data and not img.filepath:
            continue
        try:
            w, h = img.size
        except Exception:
            continue
        if max(w, h) > limit:
            k = limit / max(w, h)
            img.scale(max(1, int(w * k)), max(1, int(h * k)))
            done.append(img.name)
    return done


# ---------------------------------------------------------------- main

def main():
    a = parse_args()
    length = a.length or car_length(a.id)
    log('importing', a.src)
    import_file(os.path.abspath(a.src))
    objs = bake()
    log(len(objs), 'parts')
    objs, floors = drop_floors(objs)
    if a.drop_interior:
        gone = [o for o in objs if INTERIOR_RE.search(o['tags'])]
        for o in gone:
            bpy.data.objects.remove(o, do_unlink=True)
        objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    report = {'id': a.id, 'source': os.path.basename(a.src), 'floors_dropped': floors}
    report.update(orient(objs, a.front, a.rotate, length))
    lo, hi = bbox(objs)
    dims = (hi - lo)
    report['size_m'] = [round(v, 3) for v in dims]

    if a.keep_wheels:
        groups = {q: [o for o in objs if o.name.lower().endswith(q.lower())] for q in ('FL', 'FR', 'RL', 'RR')}
        how = 'kept'
    else:
        groups, how = find_wheels(objs, (dims.x, dims.y, dims.z))
    wheels = build_wheels(groups)
    report['wheels'] = {q: {'found': q in wheels, 'radius_m': wheels[q]['radius'] if q in wheels else None} for q in groups}
    report['wheels_by'] = how
    body_parts = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o not in wheels.values()]
    report['materials'] = name_materials(body_parts, wheels)
    for o in body_parts:
        if INTERIOR_RE.search(o['tags']):
            o.name = 'interior_' + o.name
    before, after = simplify([o for o in bpy.context.scene.objects if o.type == 'MESH'], a.tris)
    report['triangles'] = {'before': before, 'after': after}
    body_parts = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o not in wheels.values()]
    inside = [o for o in body_parts if o.name.startswith('interior_')]
    outside = [o for o in body_parts if o not in inside]
    if outside:
        join(outside, 'body')
    if inside:
        join(inside, 'interior')
    report['textures_shrunk'] = shrink_textures(a.tex)

    root = bpy.data.objects.new('car_' + a.id, None)
    bpy.context.scene.collection.objects.link(root)
    root['car'] = a.id
    root['length'] = round(dims.x, 4)
    root['width'] = round(dims.y, 4)
    root['height'] = round(dims.z, 4)
    for o in bpy.context.scene.objects:
        if o.type == 'MESH':
            o.parent = root
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=os.path.abspath(a.out),
        export_format='GLB',
        export_yup=True,
        export_apply=True,
        export_extras=True,
        export_cameras=False,
        export_lights=False,
        export_animations=False,
        export_image_format='AUTO',
    )
    with open(os.path.splitext(a.out)[0] + '.report.json', 'w') as f:
        json.dump(report, f, indent=2)
    log(json.dumps(report, indent=2))
    missing = [q for q in ('FL', 'FR', 'RL', 'RR') if q not in wheels]
    if missing:
        log('WARNING: no wheel found at', ', '.join(missing), '- they will not spin. Rename the parts or pass --keep-wheels.')


main()
