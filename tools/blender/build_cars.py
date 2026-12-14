# Construction des voitures de NeoDrift dans Blender (méthode décrite dans carkit.py).
#
# Chaque voiture = des cotes (reprises de src/config/cars.js), un profil de caisse, un profil
# d'habitacle et une fonction de détails (optiques, calandre, prises d'air, ailerons…).
# Les roues ne sont PAS ici : le jeu les construit (jantes cosmétiques, rotation, braquage).
#
# Usage (Blender 4.2+) :
#   blender -b --factory-startup --python tools/blender/build_cars.py -- --out public/models/cars [--only falke] [--render dossier]

import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib  # noqa: E402

import carkit  # noqa: E402

importlib.reload(carkit)
from carkit import (AXLE_Z, Profile, arch_lip, box, bvh, clip_line, cylinder, decal, ellipsoid,  # noqa: E402
                    loft, mirror_d, mirror_pts, offset_poly, ring_outline, shade, strip, boolean, wing, _cast,
                    apply_all, material)

from cars_specs import SPECS  # noqa: E402


class Ctx:
    """Repères d'une voiture en construction (le sol est à z = 0, l'avant vers +Y)."""

    def __init__(self, cid, spec, coll):
        self.cid, self.S, self.coll = cid, spec, coll
        self.L, self.W, self.H, self.wr, self.wb = (spec[k] for k in ('L', 'W', 'H', 'wr', 'wb'))
        self.shift = spec.get('shift', 0.0)
        self.pb = Profile(spec['body'])
        self.pc = Profile(spec['cabin'])
        self.front = self.y(self.pb.u0)
        self.rear = self.y(self.pb.u1)

    def y(self, u):
        return (0.5 - u) * self.L + self.shift

    def u(self, y):
        return 0.5 - (y - self.shift) / self.L

    def top(self, u):
        return self.pb.at(u)['zt']

    def hw(self, u):
        return self.pb.at(u)['w'] / 2

    def hit(self, p, D, targets=None):
        return _cast(targets or [self.Tb], Vector(p), Vector(D).normalized())

    def surf_z(self, x, y, targets=None):
        h = self.hit((x, y, 3.0), (0, 0, -1), targets)
        return h[0].z if h else None

    def surf_x(self, y, z, targets=None):
        h = self.hit((3.0, y, z), (-1, 0, 0), targets)
        return h[0].x if h else None

    def surf_y(self, x, z, front=True, targets=None):
        h = self.hit((x, 6.0 if front else -6.0, z), (0, -1 if front else 1, 0), targets)
        return h[0].y if h else None

    # --- raccourcis de décalcomanies (symétriques) ---
    def pair(self, name, pts, D, mat, targets=None, **kw):
        t = targets or [self.Tb]
        decal(name, pts, D, mat, t, self.coll, **kw)
        decal(name, mirror_pts(pts), mirror_d(D), mat, t, self.coll, **kw)

    def pair_strip(self, name, path, width, D, mat, targets=None, **kw):
        t = targets or [self.Tb]
        strip(name, path, width, D, mat, t, self.coll, **kw)
        strip(name, mirror_pts(path), width, mirror_d(D), mat, t, self.coll, **kw)

    def one(self, name, pts, D, mat, targets=None, **kw):
        return decal(name, pts, D, mat, targets or [self.Tb], self.coll, **kw)

    def side(self, name, yz, mat, targets=None, **kw):
        """Décalcomanie sur les deux flancs, contour donné dans le plan (y, z)."""
        kw.setdefault('reach', self.W / 2 + 0.25)
        pts = [(self.W, y, z) for (y, z) in yz]
        self.pair(name, pts, (-1, 0, 0), mat, targets, **kw)

    def side_strip(self, name, yz, width, mat, targets=None, **kw):
        kw.setdefault('reach', self.W / 2 + 0.25)
        pts = [(self.W, y, z) for (y, z) in yz]
        self.pair_strip(name, pts, width, (-1, 0, 0), mat, targets, **kw)

    def front_pair(self, name, xz, mat, D=(0, -1, 0), **kw):
        kw.setdefault('reach', 0.75)
        pts = [(x, self.front + 0.4, z) for (x, z) in xz]
        self.pair(name, pts, D, mat, **kw)

    def rear_pair(self, name, xz, mat, D=(0, 1, 0), **kw):
        kw.setdefault('reach', 0.75)
        pts = [(x, self.rear - 0.4, z) for (x, z) in xz]
        self.pair(name, pts, D, mat, **kw)

    def front_one(self, name, xz, mat, D=(0, -1, 0), **kw):
        kw.setdefault('reach', 0.75)
        return self.one(name, [(x, self.front + 0.4, z) for (x, z) in xz], D, mat, **kw)

    def rear_one(self, name, xz, mat, D=(0, 1, 0), **kw):
        kw.setdefault('reach', 0.75)
        return self.one(name, [(x, self.rear - 0.4, z) for (x, z) in xz], D, mat, **kw)

    def axle_y(self, front=True):
        return self.wb / 2 if front else -self.wb / 2


def rect(x0, x1, z0, z1, r=0.0, n=4):
    """Rectangle (arrondi si r > 0) dans un plan 2D, sens trigonométrique."""
    if r <= 0:
        return [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]
    pts = []
    for cx, cz, a0 in ((x1 - r, z0 + r, -90), (x1 - r, z1 - r, 0), (x0 + r, z1 - r, 90), (x0 + r, z0 + r, 180)):
        for k in range(n + 1):
            a = math.radians(a0 + 90 * k / n)
            pts.append((cx + r * math.cos(a), cz + r * math.sin(a)))
    return pts


def ellipse2(cx, cz, rx, rz, n=18):
    return [(cx + rx * math.cos(2 * math.pi * k / n), cz + rz * math.sin(2 * math.pi * k / n)) for k in range(n)]


# --- Habitacle et vitres ---------------------------------------------------------------------------

def build_cabin(c):
    S = c.S
    g = S['glass']
    ws, rw = g['ws'], g['rw']
    roof = S.get('roof', 'paint')
    mats = ['paint', 'glass', 'trim', roof]

    def mat_fn(u, i, ctr, nrm):
        a = 2 * math.pi * (i + 0.5) / carkit.RING
        d = math.degrees(abs(a - math.pi / 2))
        for (u0, u1, half, band) in (ws, rw):
            if u0 <= u <= u1:
                if d < half:
                    return 1
                if d < half + band:
                    return 2
        if ws[1] < u < rw[0] and d < g.get('roof_half', 55):
            return 3
        return 0

    cab = loft(f'VH_{c.cid}_cabin', c.pc, c.L, c.coll, mats, mat_fn, samples=S.get('cabin_samples', 40), shift=c.shift)
    shade(cab, 35)
    return cab


def side_windows(c):
    """Vitres latérales : contour déduit du profil de l'habitacle (montants, ceinture de caisse),
    coupé par des droites (montant B, custode), joint noir autour."""
    S = c.S
    g = S['glass']
    rail, belt = g.get('rail', 0.07), g.get('belt', 0.03)
    pc = c.pc
    n = 160
    T = []
    for k in range(n + 1):
        u = pc.u0 + (pc.u1 - pc.u0) * k / n
        T.append(Vector((c.y(u), pc.at(u)['zt'])))
    ymid = sum(p.x for p in T) / len(T)
    zmid = sum(p.y for p in T) / len(T) - 0.3
    Tp = []
    for k in range(len(T)):
        a, b = T[max(0, k - 1)], T[min(len(T) - 1, k + 1)]
        t = (b - a).normalized()
        nrm = Vector((-t.y, t.x))
        if nrm.dot(Vector((ymid, zmid)) - T[k]) < 0:
            nrm = -nrm
        Tp.append(T[k] + nrm * rail)
    Tp.sort(key=lambda p: -p.x)  # de l'avant vers l'arrière

    def ztop(y):
        for a, b in zip(Tp, Tp[1:]):
            if b.x <= y <= a.x:
                t = (a.x - y) / max(1e-6, a.x - b.x)
                return a.y + (b.y - a.y) * t
        return -1

    def zbelt(y):
        return c.top(c.u(y)) + belt + g.get('belt_rise', 0.0) * (c.y(pc.u0) - y)

    ys = [c.y(pc.u0) + (c.y(pc.u1) - c.y(pc.u0)) * k / 200 for k in range(201)]
    inside = [y for y in ys if ztop(y) - zbelt(y) > 0.02]
    if not inside:
        return
    yf, yr = max(inside), min(inside)
    m = 40
    top = [(yf + (yr - yf) * k / m, ztop(yf + (yr - yf) * k / m)) for k in range(m + 1)]
    bot = [(yr + (yf - yr) * k / m, zbelt(yr + (yf - yr) * k / m)) for k in range(m + 1)]
    poly = top + bot
    for (p0, p1, keep) in g.get('cuts', []):
        poly = clip_line(poly, p0, p1, keep)
    parts = [poly]
    fw = g.get('frame', 0.022)
    pillars = g.get('pillars', [g['bpillar']] if 'bpillar' in g else [])
    for (yb, bw, lean) in sorted(pillars, key=lambda t: -t[0]):
        rest = parts.pop()
        front = clip_line(rest, (yb + bw / 2 - lean, 0.0), (yb + bw / 2 + lean, 3.0), -1)
        back = clip_line(rest, (yb - bw / 2 - lean, 0.0), (yb - bw / 2 + lean, 3.0), 1)
        band = clip_line(clip_line(rest, (yb + bw / 2 - lean, 0.0), (yb + bw / 2 + lean, 3.0), 1),
                         (yb - bw / 2 - lean, 0.0), (yb - bw / 2 + lean, 3.0), -1)
        if len(band) >= 3:
            c.side('pillar', offset_poly(band, fw * 0.5), 'trim', targets=[c.Tc], offset=0.005, reach=c.W / 2 + 0.8)
        parts += [p for p in (front, back) if len(p) >= 3]
    for p in parts:
        # joint noir : bande fermée autour de la vitre (à moitié sous le verre)
        c.side_strip('window_frame', offset_poly(p, fw * 0.4), fw * 1.6, 'trim', targets=[c.Tc], offset=0.005, closed=True, reach=c.W / 2 + 0.8)
        c.side('window', p, 'glass', targets=[c.Tc], offset=0.01, reach=c.W / 2 + 0.8)
    c.win = (yf, yr)


# --- Pièces communes -------------------------------------------------------------------------------

def mirrors(c, y, z, mat='paint', size=(0.2, 0.13, 0.11)):
    for sx in (-1, 1):
        x = c.surf_x(y, z - 0.03, [c.Tb, c.Tc]) or c.W * 0.45
        ellipsoid('mirror', size, (sx * (x + 0.13), y - 0.02, z + 0.02), mat, c.coll, n=2.8, rot=(0, 0, math.radians(-sx * 8)))
        box('mirror_arm', (0.12, 0.05, 0.03), (sx * (x + 0.05), y - 0.02, z - 0.01), 'trim', c.coll, bevel=0.01)
        # miroir côté conducteur (face arrière)
        ellipsoid('mirror_glass', (size[0] * 0.8, 0.02, size[2] * 0.75), (sx * (x + 0.14), y - 0.02 - size[1] * 0.45, z + 0.02), 'chrome', c.coll, n=3)


def door_line(c, y, z0, z1, lean=0.0):
    c.side_strip('door_gap', [(y, z0), (y + lean, z1)], 0.008, 'trim', offset=0.004, thick=0.006)


def handle(c, y, z, mat='chrome'):
    c.side('handle', rect(y - 0.13, y, z - 0.018, z + 0.018, 0.015, 2), mat, offset=0.01, thick=0.02, rings=2)


def plate(c, front, z, w=0.52, h=0.12):
    xz = rect(-w / 2, w / 2, z - h / 2, z + h / 2, 0.015, 2)
    if front:
        c.front_one('plate', xz, 'plate', offset=0.008, thick=0.012, rings=2)
    else:
        c.rear_one('plate', xz, 'plate', offset=0.008, thick=0.012, rings=2)


def exhaust(c, x, z, r, depth=0.18, tip='chrome', y=None):
    y = c.rear + 0.06 if y is None else y
    cylinder('exhaust', r, depth, (x, y, z), tip, c.coll, axis='Y', verts=20)
    cylinder('exhaust_in', r * 0.75, depth + 0.012, (x, y - 0.004, z), 'trim', c.coll, axis='Y', verts=20)


def skirt(c, z, h=0.07, out=0.025, mat='carbon', inset=None):
    """Bas de caisse : profil collé au flanc entre les roues."""
    y0 = c.wb / 2 - c.wr * 1.25
    y1 = -c.wb / 2 + c.wr * 1.25
    for sx in (-1, 1):
        x = c.surf_x((y0 + y1) / 2, z + h) or c.W / 2
        box('skirt', (0.06 + out, y0 - y1, h), (sx * (x - 0.03 + out / 2), (y0 + y1) / 2, z + h / 2), mat, c.coll, bevel=0.015)


def arches(c, mat='paint', out=0.04, depth=0.07, a=(8, 172)):
    for sy in (1, -1):
        for sx in (-1, 1):
            arch_lip('arch_lip', sy * c.wb / 2, c.wr + 0.015, c.arch_r, depth, out, sx, mat, [c.Tb], c.coll, a0=a[0], a1=a[1])


def wing_posts(c, y, z, span, chord, aoa=10, post_x=0.42, post_h=None, mat='carbon', post_mat=None, plates=True, thick=0.045):
    """Aileron sur pieds : profil d'aile, dérives, montants posés sur la caisse."""
    wing('wing', span, chord, thick, (0, y, z), aoa, mat, c.coll)
    if plates:
        for sx in (-1, 1):
            box('wing_plate', (0.016, chord * 1.0, chord * 0.42), (sx * (span / 2 + 0.006), y - chord * 0.05, z - chord * 0.1), mat, c.coll, bevel=0.005)
    for sx in (-1, 1):
        base = c.surf_z(sx * post_x, y) or (z - 0.2)
        h = z - base
        box('wing_post', (0.025, chord * 0.55, h + 0.03), (sx * post_x, y - chord * 0.05, base + h / 2), post_mat or mat, c.coll, bevel=0.008)


def round_lamp(c, x, z, r, front=True, D=None, inner='light_head', ring='lamp', mirror=True):
    """Optique ronde : boîtier sombre + lentille lumineuse."""
    D = D or ((0, -1, 0) if front else (0, 1, 0))
    y = c.front + 0.4 if front else c.rear - 0.4
    outer = [(xx, y, zz) for (xx, zz) in ellipse2(x, z, r, r, 20)]
    core = [(xx, y, zz) for (xx, zz) in ellipse2(x, z, r * 0.68, r * 0.68, 18)]
    if mirror:
        c.pair('lamp_ring', outer, D, ring, offset=0.006, rings=2)
        c.pair('lamp_core', core, D, inner, offset=0.011, rings=2)
    else:
        c.one('lamp_ring', outer, D, ring, offset=0.006, rings=2)
        c.one('lamp_core', core, D, inner, offset=0.011, rings=2)


def louvres(c, x0, x1, y0, y1, n, mat='trim', width=0.02, targets=None):
    """Lames sur un capot / couvercle moteur (projetées vers le bas), symétriques si x0 > 0."""
    for k in range(n):
        y = y0 + (y1 - y0) * k / max(1, n - 1)
        path = [(x0, y, 2.0), (x1, y, 2.0)]
        if x0 > 0:
            c.pair_strip('louvre', path, width, (0, 0, -1), mat, targets, offset=0.006)
        else:
            strip('louvre', path, width, (0, 0, -1), mat, targets or [c.Tb], c.coll, offset=0.006)


def wheel_preview(c):
    """Roues de prévisualisation (rendu Blender uniquement, non exportées)."""
    col = bpy.data.collections.get('PREVIEW_WHEELS') or bpy.data.collections.new('PREVIEW_WHEELS')
    if col.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(col)
    tw = c.wr * 0.7
    hw = c.W / 2 - tw * 0.56
    for sy in (1, -1):
        for sx in (-1, 1):
            t = cylinder('ptire', c.wr, tw, (sx * hw, sy * c.wb / 2, c.wr), 'trim', col, axis='X', verts=40)
            m = t.modifiers.new('b', 'BEVEL')
            m.width = 0.05
            m.segments = 4
            cylinder('prim', c.wr * 0.68, tw + 0.01, (sx * hw, sy * c.wb / 2, c.wr), 'chrome', col, axis='X', verts=40)
            for k in range(5):
                a = k * 2 * math.pi / 5
                box('pspoke', (0.03, 0.05, c.wr * 1.3), (sx * (hw + tw / 2 + 0.01), sy * c.wb / 2, c.wr), 'chrome', col,
                    rot=(a, 0, 0))


# --- Construction ---------------------------------------------------------------------------------

def build_car(cid):
    spec = SPECS[cid]
    name = f'VH_{cid}'
    coll = bpy.data.collections.get(name)
    if coll:
        for o in list(coll.objects):
            bpy.data.objects.remove(o, do_unlink=True)
    else:
        coll = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(coll)
    c = Ctx(cid, spec, coll)

    sill = spec.get('sill', 0.0)

    def body_mat(u, i, ctr, nrm):
        if nrm.z < -0.45:
            return 1
        if ctr.z < sill and abs(nrm.z) < 0.9:
            return 1
        return 0

    body = loft(f'{name}_body', c.pb, c.L, coll, ['paint', 'trim'], body_mat, samples=spec.get('body_samples', 52), shift=c.shift)
    c.arch_r = c.wr * spec.get('arch', 1.12)
    for sy in (1, -1):
        cut = cylinder('cut', c.arch_r, c.W * 1.6, (0, sy * c.wb / 2, c.wr + 0.015), 'trim', coll, axis='X', verts=56)
        boolean(body, cut)
    shade(body, spec.get('smooth', 40))
    c.body = body
    c.Tb = bvh(body)
    c.cabin = build_cabin(c)
    c.Tc = bvh(c.cabin)
    side_windows(c)
    spec['details'](c, sys.modules[__name__])
    # lame avant : collée sous le bouclier (sinon elle dépasse comme une planche posée au sol)
    for o in list(c.coll.objects):
        if o.name.startswith('splitter'):
            bpy.context.view_layer.update()
            ys = [(o.matrix_world @ Vector(v)).y for v in o.bound_box]
            zc = o.location.z
            o.scale.x *= 0.86
            nose = max((c.surf_y(c.W * 0.34, zc + dz) or -9) for dz in (0.03, 0.08))
            if nose > -9:
                o.location.y += (nose + 0.01) - max(ys)

    for o in coll.objects:
        o.location.z += AXLE_Z - c.wr
    return c


def export_car(cid, out_dir):
    coll = bpy.data.collections[f'VH_{cid}']
    objs = list(coll.objects)
    for o in objs:
        if o.modifiers:
            apply_all(o)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = f'VH_{cid}'
    bpy.ops.object.material_slot_remove_unused()
    bpy.ops.object.select_all(action='DESELECT')
    joined.select_set(True)
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, f'{cid}.glb')
    bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format='GLB', export_apply=True, export_yup=True,
                              export_normals=True, export_texcoords=False, export_materials='EXPORT', export_extras=False,
                              export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
                              export_draco_position_quantization=14, export_draco_normal_quantization=10)
    tris = sum(len(p.vertices) - 2 for p in joined.data.polygons)
    return {'car': cid, 'tris': tris, 'kb': round(os.path.getsize(path) / 1024)}


# --- Rendu de contrôle ------------------------------------------------------------------------------

def setup_render():
    sc = bpy.context.scene
    for o in list(sc.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for eng in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
        try:
            sc.render.engine = eng
            break
        except TypeError:
            pass
    sc.render.resolution_x, sc.render.resolution_y = 960, 540
    sc.render.film_transparent = False
    world = sc.world or bpy.data.worlds.new('W')
    sc.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (0.55, 0.72, 0.9, 1)
    bg.inputs['Strength'].default_value = 0.9
    sun = bpy.data.lights.new('sun', 'SUN')
    sun.energy = 3.2
    so = bpy.data.objects.new('sun', sun)
    so.rotation_euler = (math.radians(45), 0, math.radians(35))
    sc.collection.objects.link(so)
    bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, AXLE_Z - 0.4))
    g = bpy.context.active_object
    gm = bpy.data.materials.new('ground')
    gm.use_nodes = True
    b = next(n for n in gm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (0.35, 0.36, 0.38, 1)
    g.data.materials.append(gm)
    cam = bpy.data.cameras.new('cam')
    cam.lens = 50
    co = bpy.data.objects.new('cam', cam)
    sc.collection.objects.link(co)
    sc.camera = co
    tgt = bpy.data.objects.new('tgt', None)
    sc.collection.objects.link(tgt)
    con = co.constraints.new('TRACK_TO')
    con.target = tgt
    return co, tgt


def render_views(c, out_dir, paint=(0.9, 0.3, 0.1)):
    co, tgt = bpy.data.objects['cam'], bpy.data.objects['tgt']
    material('paint')
    pm = bpy.data.materials['paint']
    next(n for n in pm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Base Color'].default_value = (*paint, 1)
    for o in bpy.data.collections['PREVIEW_WHEELS'].objects:
        o.location.z += AXLE_Z - c.wr if o.get('shifted') is None else 0
        o['shifted'] = 1
    bpy.data.objects['Plane'].location.z = AXLE_Z - c.wr
    tgt.location = (0, 0, AXLE_Z - c.wr + c.H * 0.45)
    d = c.L * 1.75
    views = {'av': (d * 0.62, d * 0.78, 0.9), 'ar': (-d * 0.62, -d * 0.78, 1.25), 'cote': (d * 1.05, 0.0, 0.45),
             'face': (0.0, d * 1.1, 0.5)}
    for k, (x, y, z) in views.items():
        co.location = (x, y, AXLE_Z - c.wr + z)
        bpy.context.scene.render.filepath = os.path.join(out_dir, f'{c.cid}_{k}.png')
        bpy.ops.render.render(write_still=True)


def build_all(out_dir, only=None, render=None):
    results = []
    if render:
        setup_render()
    for cid in SPECS:
        if only and cid not in only:
            continue
        c = build_car(cid)
        if render:
            for col in list(bpy.data.collections):
                if col.name.startswith('VH_'):
                    col.hide_render = col.name != f'VH_{cid}'
            old = bpy.data.collections.get('PREVIEW_WHEELS')
            if old:
                for o in list(old.objects):
                    bpy.data.objects.remove(o, do_unlink=True)
            wheel_preview(c)
            render_views(c, render, SPECS[cid].get('preview', (0.9, 0.3, 0.1)))
        if out_dir:
            results.append(export_car(cid, out_dir))
    return results


if __name__ == '__main__' and '--' in sys.argv:
    args = sys.argv[sys.argv.index('--') + 1:]
    out = args[args.index('--out') + 1] if '--out' in args else None
    only = args[args.index('--only') + 1].split(',') if '--only' in args else None
    rnd = args[args.index('--render') + 1] if '--render' in args else None
    for r in build_all(out, only, rnd):
        print('EXPORT', r)
