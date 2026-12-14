# Construction des carrosseries de NeoDrift dans Blender (skill blender-image-to-3d, méthode « loft »).
#
# Chaque voiture est construite à partir de ses vraies cotes (config/cars.js) :
# - caisse : sections transversales (superellipses) mesurées à des stations le long de la voiture,
#   reliées en une coque fermée, passages de roue creusés par booléen ;
# - habitacle : même méthode, plus étroit en haut (« tumblehome ») ; les faces du toit et des montants
#   reçoivent la peinture, les autres le verre ;
# - optiques, calandre, boucliers, bas de caisse, rétroviseurs, ailerons… en objets séparés
#   (matériaux distincts).
# Les roues ne sont PAS ici : le jeu les construit (jantes cosmétiques, rotation, braquage).
#
# Repère Blender : Z en haut, avant vers +Y (devient -Z dans Three.js après export glTF),
# origine = point du jeu (centre des roues à z = -0,244 m, comme Car.js).
# Matériaux (rôles lus par le jeu) : paint, glass, trim, chrome, light_head, light_tail, plate, accent.
#
# Usage (Blender 4.2+) :
#   blender --background --python tools/blender/build_cars.py -- --out public/models/cars [--only pulse]
# ou dans une session Blender connectée : exec(open(chemin).read()); build_all(out_dir)

import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

AXLE_Z = -0.244  # hauteur des centres de roue dans le repère du jeu (Car.js)

# Cotes reprises de src/config/cars.js (longueur, largeur, hauteur, rayon de roue, empattement)
CARS = {
    'pulse': dict(L=3.7, W=1.72, H=1.42, wr=0.31, wb=2.35),
    'vandal': dict(L=4.7, W=1.92, H=1.3, wr=0.35, wb=2.85),
    'titan': dict(L=4.35, W=1.98, H=1.85, wr=0.43, wb=2.65),
    'kaze': dict(L=4.3, W=1.76, H=1.28, wr=0.33, wb=2.5),
    'nova': dict(L=4.55, W=2.0, H=1.14, wr=0.35, wb=2.7),
}

# Profils : stations (u : 0 = avant, 1 = arrière ; z en fraction de H au-dessus du sol ;
# wb / wt : largeur en bas / en haut, en fraction de W ; n : rondeur de la section, 2 = ellipse, 6 = carré).
PROFILES = {
    'pulse': {  # citadine bombée, capot court, hayon vertical
        'body': [
            (0.000, 0.17, 0.40, 0.74, 0.70, 2.6),
            (0.025, 0.12, 0.50, 0.90, 0.86, 3.2),
            (0.090, 0.11, 0.56, 0.97, 0.94, 3.8),
            (0.300, 0.11, 0.61, 1.00, 0.97, 4.2),
            (0.620, 0.11, 0.63, 1.00, 0.97, 4.2),
            (0.900, 0.12, 0.65, 0.98, 0.95, 4.0),
            (0.975, 0.14, 0.64, 0.93, 0.90, 3.4),
            (1.000, 0.18, 0.60, 0.84, 0.80, 2.8),
        ],
        'cabin': [
            (0.300, 0.57, 0.62, 0.84, 0.84, 3.0),
            (0.470, 0.58, 0.97, 0.84, 0.74, 3.0),
            (0.860, 0.60, 0.99, 0.84, 0.75, 3.0),
            (0.955, 0.61, 0.70, 0.84, 0.84, 3.0),
        ],
        'pillars': [(0, 1), (2, 3)],  # segments de l'habitacle en peinture (montants)
        # version course : aileron de toit, splitter, élargisseurs d'ailes, jupes, bandes, numéro
        'extras': ['mirrors', 'roofwing', 'splitter', 'canards', 'archflares', 'skirts', 'hoodvents',
                   'racestripes', 'roundels', 'diffuser', 'raceexhaust'],
    },
    'vandal': {  # muscle car : long capot, coffre plat
        'body': [
            (0.000, 0.16, 0.44, 0.86, 0.82, 4.6),
            (0.020, 0.12, 0.52, 0.96, 0.92, 5.0),
            (0.100, 0.11, 0.57, 1.00, 0.96, 5.2),
            (0.420, 0.11, 0.60, 1.00, 0.97, 5.2),
            (0.700, 0.11, 0.61, 1.00, 0.97, 5.2),
            (0.950, 0.12, 0.62, 0.99, 0.96, 5.0),
            (1.000, 0.16, 0.60, 0.94, 0.90, 4.4),
        ],
        'cabin': [
            (0.420, 0.56, 0.61, 0.80, 0.80, 3.4),
            (0.550, 0.57, 0.95, 0.80, 0.72, 3.4),
            (0.760, 0.57, 0.95, 0.80, 0.72, 3.4),
            (0.900, 0.58, 0.63, 0.80, 0.80, 3.4),
        ],
        'pillars': [(0, 1), (2, 3)],
        'extras': ['mirrors', 'scoop', 'stripes', 'ducktail', 'dualexhaust'],
    },
    'titan': {  # tout-terrain carré, haut sur pattes
        'body': [
            (0.000, 0.20, 0.50, 0.92, 0.90, 6.0),
            (0.030, 0.18, 0.56, 0.96, 0.94, 6.0),
            (0.250, 0.18, 0.60, 0.98, 0.96, 6.0),
            (0.970, 0.18, 0.60, 0.98, 0.96, 6.0),
            (1.000, 0.20, 0.58, 0.95, 0.93, 6.0),
        ],
        'cabin': [
            (0.280, 0.56, 0.61, 0.86, 0.86, 5.0),
            (0.380, 0.57, 0.97, 0.86, 0.86, 5.0),
            (0.970, 0.57, 0.97, 0.86, 0.86, 5.0),
            (0.995, 0.57, 0.62, 0.86, 0.86, 5.0),
        ],
        'pillars': [(0, 1), (2, 3)],
        'extras': ['mirrors', 'rack', 'bullbar', 'spare', 'flares', 'snorkel'],
    },
    'kaze': {  # coupé japonais des années 90 : nez fin, phares escamotables, aileron
        'body': [
            (0.000, 0.15, 0.36, 0.80, 0.74, 3.2),
            (0.030, 0.11, 0.42, 0.94, 0.88, 3.8),
            (0.120, 0.10, 0.47, 0.99, 0.94, 4.2),
            (0.380, 0.10, 0.52, 1.00, 0.96, 4.4),
            (0.700, 0.10, 0.55, 1.00, 0.96, 4.4),
            (0.940, 0.11, 0.58, 0.98, 0.94, 4.2),
            (1.000, 0.15, 0.56, 0.92, 0.88, 3.6),
        ],
        'cabin': [
            (0.380, 0.48, 0.53, 0.80, 0.80, 3.0),
            (0.530, 0.49, 0.90, 0.80, 0.70, 3.0),
            (0.740, 0.51, 0.90, 0.80, 0.70, 3.0),
            (0.920, 0.54, 0.59, 0.80, 0.80, 3.0),
        ],
        'pillars': [(0, 1), (2, 3)],
        'extras': ['mirrors', 'wing', 'popups', 'skirts'],
    },
    'nova': {  # supercar à moteur central : très basse, cabine avancée, gros aileron
        'body': [
            (0.000, 0.13, 0.28, 0.84, 0.74, 3.0),
            (0.040, 0.10, 0.34, 0.96, 0.88, 3.4),
            (0.180, 0.09, 0.42, 1.00, 0.92, 3.8),
            (0.420, 0.09, 0.47, 1.00, 0.90, 3.8),
            (0.640, 0.09, 0.54, 1.00, 0.94, 4.0),
            (0.880, 0.10, 0.58, 1.00, 0.96, 4.4),
            (1.000, 0.13, 0.58, 0.96, 0.92, 4.4),
        ],
        'cabin': [
            (0.320, 0.42, 0.47, 0.76, 0.76, 2.6),
            (0.500, 0.44, 0.90, 0.76, 0.62, 2.6),
            (0.660, 0.49, 0.90, 0.76, 0.62, 2.6),
            (0.860, 0.53, 0.59, 0.76, 0.76, 2.6),
        ],
        'pillars': [(0, 1), (2, 3)],
        'extras': ['mirrors', 'bigwing', 'intakes', 'skirts', 'diffuser', 'quadexhaust'],
    },
}

RING = 28  # points par section (le jeu reste en low-poly propre)

# Couleurs des matériaux dans Blender (le jeu remplace « paint » par la peinture choisie)
MATS = {
    'paint': ((0.95, 0.42, 0.23, 1), 0.35, 0.1),
    'glass': ((0.05, 0.06, 0.09, 1), 0.08, 0.3),
    'trim': ((0.03, 0.03, 0.035, 1), 0.6, 0.1),
    'chrome': ((0.85, 0.86, 0.88, 1), 0.15, 1.0),
    'light_head': ((1.0, 0.97, 0.9, 1), 0.2, 0.0),
    'light_tail': ((0.6, 0.03, 0.04, 1), 0.3, 0.0),
    'plate': ((0.92, 0.91, 0.87, 1), 0.6, 0.0),
    'accent': ((0.95, 0.42, 0.23, 1), 0.4, 0.1),
    'stripe': ((0.94, 0.93, 0.9, 1), 0.35, 0.05),
}


# --- Outils --------------------------------------------------------------------------------------

def material(name):
    m = bpy.data.materials.get(name)
    if m is None:
        m = bpy.data.materials.new(name)
        m.use_nodes = True
    col, rough, metal = MATS[name]
    bsdf = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = col
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if name.startswith('light_'):
        bsdf.inputs['Emission Color'].default_value = col
        bsdf.inputs['Emission Strength'].default_value = 2.0
    m.diffuse_color = col
    return m


def link(obj, coll):
    coll.objects.link(obj)
    return obj


def section(wb, wt, zb, zt, n, W, H):
    """Points d'une section (x, z) : superellipse dont la largeur passe de wb (bas) à wt (haut)."""
    pts = []
    zc = (zb + zt) / 2 * H
    hz = (zt - zb) / 2 * H
    for i in range(RING):
        a = 2 * math.pi * i / RING
        c, s = math.cos(a), math.sin(a)
        ex = 2 / n
        x = math.copysign(abs(c) ** ex, c)
        z = math.copysign(abs(s) ** ex, s)
        t = (z + 1) / 2  # 0 en bas, 1 en haut
        half_w = (wb + (wt - wb) * t) * W / 2
        pts.append((x * half_w, zc + z * hz))
    return pts


def densify(stations, steps):
    """Ajoute des stations intermédiaires (interpolées) : (station, index du segment d'origine)."""
    out = []
    for k, (a, b) in enumerate(zip(stations, stations[1:])):
        for i in range(steps):
            t = i / steps
            out.append((tuple(x + (y - x) * t for x, y in zip(a, b)), k))
    out.append((stations[-1], len(stations) - 2))
    return out


def loft(name, stations, dims, coll, mat_for_face=None, steps=3):
    """Coque fermée reliant les sections ; renvoie l'objet."""
    L, W, H = dims['L'], dims['W'], dims['H']
    bm = bmesh.new()
    rings = []
    dense = densify(stations, steps)
    for ((u, zb, zt, wb, wt, n), _k) in dense:
        y = (0.5 - u) * L  # avant vers +Y
        ring = [bm.verts.new((x, y, z)) for (x, z) in section(wb, wt, zb, zt, n, W, H)]
        rings.append(ring)
    faces_by_seg = []
    for k in range(len(rings) - 1):
        a, b = rings[k], rings[k + 1]
        seg = []
        seg_index = dense[k][1]
        for i in range(RING):
            j = (i + 1) % RING
            seg.append(bm.faces.new((a[i], a[j], b[j], b[i])))
        faces_by_seg.append((seg_index, seg))
    # bouchons avant et arrière
    for ring, rev in ((rings[0], True), (rings[-1], False)):
        bm.faces.new(list(reversed(ring)) if rev else ring)
    bm.normal_update()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    if mat_for_face:
        for k, seg in faces_by_seg:
            for f in seg:
                f.material_index = mat_for_face(k, f)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    return link(obj, coll)


def box(name, size, loc, mat, coll, bevel=0.0, rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    obj.data.materials.append(material(mat))
    link(obj, coll)
    if bevel > 0:
        mod = obj.modifiers.new('bevel', 'BEVEL')
        mod.width = bevel
        mod.segments = 2
        mod.limit_method = 'ANGLE'
    return obj


def cylinder(name, r, depth, loc, mat, coll, axis='X', verts=16):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=verts, radius1=r, radius2=r, depth=depth)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    if axis == 'X':
        obj.rotation_euler = (0, math.pi / 2, 0)
    elif axis == 'Y':
        obj.rotation_euler = (math.pi / 2, 0, 0)
    obj.data.materials.append(material(mat))
    return link(obj, coll)


def apply_all(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    for mod in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=mod.name)


def shade(obj, angle=38):
    """Lissage par angle : panneaux lisses, arêtes vives aux plis de la carrosserie."""
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    try:
        bpy.ops.object.shade_auto_smooth(angle=math.radians(angle))
    except (AttributeError, RuntimeError, TypeError):
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle))


def body_z(prof, u, H):
    """Hauteur du dessus de caisse à la station u (interpolée)."""
    st = prof['body']
    for a, b in zip(st, st[1:]):
        if a[0] <= u <= b[0]:
            t = (u - a[0]) / max(1e-6, b[0] - a[0])
            return (a[2] + (b[2] - a[2]) * t) * H
    return st[-1][2] * H


def body_half_w(prof, u, W):
    st = prof['body']
    for a, b in zip(st, st[1:]):
        if a[0] <= u <= b[0]:
            t = (u - a[0]) / max(1e-6, b[0] - a[0])
            return (a[4] + (b[4] - a[4]) * t) * W / 2
    return st[-1][4] * W / 2


# --- Voiture -------------------------------------------------------------------------------------

def build_car(car_id):
    d = CARS[car_id]
    prof = PROFILES[car_id]
    L, W, H, wr, wbase = d['L'], d['W'], d['H'], d['wr'], d['wb']
    name = f'VH_{car_id}'
    coll = bpy.data.collections.get(name)
    if coll:  # reconstruction propre
        for o in list(coll.objects):
            bpy.data.objects.remove(o, do_unlink=True)
    else:
        coll = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(coll)

    # Caisse
    body = loft(f'{name}_body', prof['body'], d, coll, steps=4)
    body.data.materials.append(material('paint'))
    body.data.materials.append(material('trim'))
    # bas de caisse sombre : faces sous 30 % de la hauteur de caisse
    for f in body.data.polygons:
        if f.center.z < (prof['body'][2][1] + 0.07) * H and abs(f.normal.z) < 0.9:
            f.material_index = 1
        if f.normal.z < -0.6:
            f.material_index = 1
    # Ailes bombées au-dessus des roues quand la caisse est plus basse que le passage de roue
    # (voitures basses : Nova, Kaze…). Fusionnées à la caisse (booléen union) avant la découpe.
    arch_r = wr * 1.16
    arch_top = wr + 0.02 + arch_r + 0.06
    for sy in (1, -1):
        u_axle = 0.5 - sy * wbase / (2 * L)
        if body_z(prof, u_axle, H) >= arch_top:
            continue
        hw = body_half_w(prof, u_axle, W)
        span = arch_r * 1.35
        zt = arch_top / H
        zb = prof['body'][2][1]
        pod_w = 0.36  # fraction de W
        for sx in (-1, 1):
            st = [
                (0.0, zb, zt * 0.72, pod_w * 0.7, pod_w * 0.5, 3.0),
                (0.25, zb, zt, pod_w, pod_w * 0.8, 3.4),
                (0.75, zb, zt, pod_w, pod_w * 0.8, 3.4),
                (1.0, zb, zt * 0.72, pod_w * 0.7, pod_w * 0.5, 3.0),
            ]
            pod_dims = dict(L=span * 2, W=W, H=H)
            pod = loft(f'{name}_fender', st, pod_dims, coll, steps=3)
            pod.data.materials.append(material('paint'))
            pod.location = (sx * (hw - pod_w * W / 2 + 0.01), sy * wbase / 2, 0)
            mod = body.modifiers.new('fender', 'BOOLEAN')
            mod.operation = 'UNION'
            mod.object = pod
            mod.solver = 'EXACT'
            apply_all(body)
            bpy.data.objects.remove(pod, do_unlink=True)
    # Passages de roue (booléen) ; les parois découpées prennent le matériau sombre du découpeur
    for sy in (1, -1):
        cut = cylinder(f'{name}_cut', arch_r, W * 1.4, (0, sy * wbase / 2, wr + 0.02), 'trim', coll, axis='X', verts=28)
        mod = body.modifiers.new('arch', 'BOOLEAN')
        mod.operation = 'DIFFERENCE'
        mod.object = cut
        mod.solver = 'EXACT'
        try:
            mod.material_mode = 'TRANSFER'
        except (AttributeError, TypeError):
            pass
        apply_all(body)
        bpy.data.objects.remove(cut, do_unlink=True)
    shade(body)

    # Habitacle : toit et montants en peinture, vitres ailleurs
    pillars = set()
    for a, b in prof['pillars']:
        pillars.update(range(a, b))

    def cabin_mat(seg, f):
        if f.normal.z > 0.72:
            return 0  # toit
        if seg == 1 and abs(f.normal.x) > 0.55:
            # vitres latérales : montant central (B) en peinture au milieu de la cabine
            yc = f.calc_center_median().y
            ys = [(0.5 - s[0]) * L for s in prof['cabin']]
            mid = (ys[1] + ys[2]) / 2
            if abs(yc - mid) < 0.025 * L:
                return 0
        return 1

    cabin = loft(f'{name}_cabin', prof['cabin'], d, coll, mat_for_face=cabin_mat, steps=6)
    cabin.data.materials.append(material('paint'))
    cabin.data.materials.append(material('glass'))
    shade(cabin, 30)

    # Repères utiles
    front_y = L / 2
    rear_y = -L / 2
    nose_top = body_z(prof, 0.03, H)
    tail_top = body_z(prof, 0.97, H)

    # Phares (avant) et feux (arrière) : blocs biseautés encastrés dans la face
    hw_f = body_half_w(prof, 0.03, W)
    hw_r = body_half_w(prof, 0.97, W)
    ex = set(prof['extras'])
    if 'popups' not in ex:
        for sx in (-1, 1):
            box(f'{name}_head', (W * 0.2, 0.08, 0.09), (sx * hw_f * 0.66, front_y - 0.035, nose_top - 0.07), 'light_head', coll, bevel=0.015)
    for sx in (-1, 1):
        box(f'{name}_tail', (W * 0.24, 0.08, 0.075), (sx * hw_r * 0.62, rear_y + 0.03, tail_top - 0.07), 'light_tail', coll, bevel=0.012)
    # bandeau entre les feux arrière (signature lumineuse)
    box(f'{name}_tailbar', (W * 0.34, 0.06, 0.025), (0, rear_y + 0.02, tail_top - 0.07), 'light_tail', coll)
    # calandre et bouclier
    box(f'{name}_grille', (W * 0.46, 0.08, 0.12), (0, front_y - 0.02, nose_top - 0.22), 'trim', coll, bevel=0.02)
    box(f'{name}_lip', (W * 0.86, 0.14, 0.05), (0, front_y - 0.05, prof['body'][1][1] * H + 0.03), 'trim', coll, bevel=0.015)
    box(f'{name}_rearbumper', (W * 0.9, 0.12, 0.08), (0, rear_y + 0.04, prof['body'][-2][1] * H + 0.06), 'trim', coll, bevel=0.015)
    box(f'{name}_plate', (0.42, 0.03, 0.11), (0, rear_y - 0.005, prof['body'][-2][1] * H + 0.22), 'plate', coll)

    if 'mirrors' in ex:
        c0 = prof['cabin'][0]
        my = (0.5 - c0[0]) * L - 0.12
        for sx in (-1, 1):
            box(f'{name}_mirror', (0.16, 0.1, 0.09), (sx * (body_half_w(prof, c0[0], W) + 0.06), my, c0[1] * H + 0.09), 'paint', coll, bevel=0.02)
    if 'roofspoiler' in ex:
        c = prof['cabin'][2]
        box(f'{name}_roofspoiler', (W * 0.7, 0.16, 0.035), (0, (0.5 - c[0]) * L - 0.06, c[2] * H - 0.01), 'paint', coll, bevel=0.01)
    if 'roofwing' in ex:
        # aileron de toit façon rallye : plan incliné porté par deux cols de cygne, dérives latérales
        c = prof['cabin'][2]
        roof = c[2] * H
        y = (0.5 - c[0]) * L - 0.02
        box(f'{name}_wing', (W * 0.96, 0.34, 0.035), (0, y, roof + 0.13), 'trim', coll, bevel=0.01, rot=(math.radians(-9), 0, 0))
        box(f'{name}_wingflap', (W * 0.96, 0.1, 0.025), (0, y - 0.19, roof + 0.17), 'paint', coll, bevel=0.008, rot=(math.radians(-22), 0, 0))
        for sx in (-1, 1):
            box(f'{name}_wingplate', (0.02, 0.44, 0.17), (sx * W * 0.49, y - 0.03, roof + 0.12), 'trim', coll, bevel=0.005)
            box(f'{name}_wingpost', (0.035, 0.08, 0.15), (sx * W * 0.24, y + 0.06, roof + 0.05), 'trim', coll)
    if 'splitter' in ex:
        z0 = prof['body'][1][1] * H
        box(f'{name}_splitter', (W * 0.98, 0.3, 0.03), (0, front_y - 0.01, z0 - 0.02), 'trim', coll, bevel=0.008)
        box(f'{name}_tow', (0.05, 0.08, 0.05), (W * 0.3, front_y + 0.04, z0 + 0.06), 'accent', coll)
    if 'canards' in ex:
        for sx in (-1, 1):
            for dz, ang in ((0.0, 10), (0.09, 16)):
                box(f'{name}_canard', (0.2, 0.15, 0.018), (sx * hw_f * 0.9, front_y - 0.12, nose_top - 0.3 + dz), 'trim', coll,
                    rot=(0, math.radians(sx * ang), math.radians(sx * 14)))
    if 'archflares' in ex:
        # élargisseurs : lèvre d'aile en arc au-dessus de chaque roue, couleur caisse
        rr = wr * 1.16 + 0.05
        cz = wr + 0.02
        segs = 9
        for sy in (1, -1):
            cy = sy * wbase / 2
            u_axle = 0.5 - cy / L
            xw = body_half_w(prof, u_axle, W) + 0.025
            for sx in (-1, 1):
                for k in range(segs):
                    a = math.radians(12 + (156 / (segs - 1)) * k)
                    seg_len = 2 * rr * math.sin(math.radians(156 / (segs - 1)) / 2) + 0.03
                    box(f'{name}_flare', (0.09, seg_len, 0.075),
                        (sx * xw, cy + rr * math.cos(a), cz + rr * math.sin(a)), 'paint', coll,
                        bevel=0.012, rot=(a + math.pi / 2, 0, 0))
    if 'hoodvents' in ex:
        hz = body_z(prof, 0.2, H)
        for sx in (-1, 1):
            box(f'{name}_vent', (0.24, 0.3, 0.02), (sx * 0.24, (0.5 - 0.2) * L, hz + 0.004), 'trim', coll, bevel=0.006, rot=(math.radians(-5), 0, 0))
            for k in range(3):
                box(f'{name}_ventfin', (0.22, 0.018, 0.024), (sx * 0.24, (0.5 - 0.2) * L - 0.1 + k * 0.1, hz + 0.012), 'paint', coll, rot=(math.radians(-5), 0, 0))
    if 'racestripes' in ex:
        # deux bandes blanches capot + toit + hayon
        hz = body_z(prof, 0.19, H)
        c1, c2 = prof['cabin'][1], prof['cabin'][2]
        for sx in (-1, 1):
            x = sx * 0.12
            box(f'{name}_stripe', (0.13, 0.2 * L, 0.012), (x, (0.5 - 0.19) * L, hz + 0.006), 'stripe', coll, rot=(math.radians(-5), 0, 0))
            box(f'{name}_stripe', (0.13, (c2[0] - c1[0]) * L * 0.92, 0.012), (x, (0.5 - (c1[0] + c2[0]) / 2) * L, max(c1[2], c2[2]) * H - 0.004), 'stripe', coll)
            box(f'{name}_stripe', (0.13, 0.012, tail_top * 0.18), (x, rear_y + 0.012, tail_top - 0.2), 'stripe', coll)
    if 'roundels' in ex:
        # panneau de numéro sur les portières avec un « 7 »
        u = 0.47
        z = 0.4 * H
        for sx in (-1, 1):
            xs = sx * (body_half_w(prof, u, W) + 0.004)
            yc = (0.5 - u) * L
            box(f'{name}_roundel', (0.02, 0.46, 0.34), (xs, yc, z), 'stripe', coll, bevel=0.006)
            xd = xs + sx * 0.012
            box(f'{name}_digit', (0.012, 0.2, 0.045), (xd, yc, z + 0.1), 'trim', coll)
            box(f'{name}_digit', (0.012, 0.045, 0.25), (xd, yc - sx * 0.0, z - 0.03), 'trim', coll, rot=(math.radians(-sx * 22 if sx > 0 else 22), 0, 0))
    if 'raceexhaust' in ex:
        z0 = prof['body'][-1][1] * H + 0.03
        cylinder(f'{name}_exhaust', 0.065, 0.2, (W * 0.3, rear_y - 0.03, z0), 'chrome', coll, axis='Y', verts=16)
        cylinder(f'{name}_exhaustin', 0.045, 0.21, (W * 0.3, rear_y - 0.035, z0), 'trim', coll, axis='Y', verts=16)
    if 'scoop' in ex:
        box(f'{name}_scoop', (W * 0.3, L * 0.16, 0.08), (0, L * 0.26, body_z(prof, 0.24, H) + 0.03), 'trim', coll, bevel=0.03)
    if 'stripes' in ex:
        for sx in (-1, 1):
            box(f'{name}_stripe', (0.13, L * 0.36, 0.012), (sx * 0.15, L * 0.29, body_z(prof, 0.21, H) + 0.004), 'accent', coll)
            box(f'{name}_stripe', (0.13, L * 0.08, 0.012), (sx * 0.15, -L * 0.45, body_z(prof, 0.95, H) + 0.004), 'accent', coll)
    if 'ducktail' in ex:
        box(f'{name}_ducktail', (W * 0.88, 0.22, 0.05), (0, rear_y + 0.12, tail_top + 0.03), 'paint', coll, bevel=0.015, rot=(math.radians(-10), 0, 0))
    if 'wing' in ex:
        y = rear_y + 0.24
        box(f'{name}_wing', (W * 0.94, 0.28, 0.035), (0, y, tail_top + 0.2), 'paint', coll, bevel=0.01, rot=(math.radians(-6), 0, 0))
        for sx in (-1, 1):
            box(f'{name}_wingpost', (0.04, 0.12, 0.2), (sx * W * 0.34, y, tail_top + 0.09), 'trim', coll)
    if 'bigwing' in ex:
        y = rear_y + 0.22
        box(f'{name}_wing', (W * 1.02, 0.36, 0.04), (0, y, tail_top + 0.34), 'trim', coll, bevel=0.01, rot=(math.radians(-8), 0, 0))
        for sx in (-1, 1):
            box(f'{name}_wingplate', (0.02, 0.42, 0.2), (sx * W * 0.51, y, tail_top + 0.32), 'trim', coll)
            box(f'{name}_wingpost', (0.04, 0.16, 0.32), (sx * W * 0.28, y + 0.02, tail_top + 0.17), 'trim', coll)
    if 'popups' in ex:
        for sx in (-1, 1):
            box(f'{name}_popup', (W * 0.22, 0.24, 0.05), (sx * hw_f * 0.62, front_y - 0.3, body_z(prof, 0.08, H) + 0.015), 'paint', coll, bevel=0.01)
            box(f'{name}_head', (W * 0.12, 0.04, 0.05), (sx * hw_f * 0.6, front_y - 0.02, nose_top - 0.1), 'light_head', coll, bevel=0.01)
    if 'intakes' in ex:
        for sx in (-1, 1):
            box(f'{name}_intake', (0.06, 0.6, 0.2), (sx * (W * 0.5 - 0.02), -L * 0.1, 0.34 * H), 'trim', coll, bevel=0.02)
    if 'skirts' in ex:
        for sx in (-1, 1):
            box(f'{name}_skirt', (0.06, wbase - wr * 2.5, 0.08), (sx * W * 0.495, 0, prof['body'][2][1] * H + 0.03), 'trim', coll, bevel=0.015)
    if 'diffuser' in ex:
        box(f'{name}_diffuser', (W * 0.72, 0.3, 0.1), (0, rear_y + 0.12, prof['body'][-1][1] * H), 'trim', coll)
        for k in range(-2, 3):
            box(f'{name}_fin', (0.02, 0.32, 0.12), (k * 0.16, rear_y + 0.12, prof['body'][-1][1] * H + 0.02), 'trim', coll)
    if 'dualexhaust' in ex:
        for sx in (-1, 1):
            cylinder(f'{name}_exhaust', 0.045, 0.16, (sx * W * 0.32, rear_y - 0.02, prof['body'][-1][1] * H + 0.02), 'chrome', coll, axis='Y', verts=12)
    if 'quadexhaust' in ex:
        for sx in (-1, 1):
            for dx in (-0.06, 0.06):
                cylinder(f'{name}_exhaust', 0.04, 0.14, (sx * 0.14 + dx, rear_y - 0.02, prof['body'][-1][1] * H + 0.1), 'chrome', coll, axis='Y', verts=12)
    if 'rack' in ex:
        top = prof['cabin'][1][2] * H + 0.07
        for sx in (-1, 1):
            box(f'{name}_rackrail', (0.05, L * 0.5, 0.05), (sx * W * 0.38, -L * 0.12, top), 'trim', coll)
        for k in (-0.34, -0.12, 0.1):
            box(f'{name}_rackbar', (W * 0.78, 0.05, 0.04), (0, L * k, top), 'trim', coll)
    if 'bullbar' in ex:
        for z in (0.2, 0.38):
            box(f'{name}_bullbar', (W * 0.8, 0.07, 0.07), (0, front_y + 0.1, z * H), 'chrome', coll, bevel=0.02)
        for sx in (-1, 1):
            box(f'{name}_bullpost', (0.07, 0.07, 0.3 * H), (sx * W * 0.3, front_y + 0.1, 0.29 * H), 'chrome', coll)
    if 'spare' in ex:
        sp = cylinder(f'{name}_spare', wr * 0.9, 0.22, (0, rear_y - 0.12, 0.42 * H), 'trim', coll, axis='Y', verts=20)
        cylinder(f'{name}_sparehub', wr * 0.45, 0.24, (0, rear_y - 0.12, 0.42 * H), 'chrome', coll, axis='Y', verts=12)
    if 'flares' in ex:
        for sx in (-1, 1):
            for sy in (1, -1):
                box(f'{name}_flare', (0.09, wr * 2.7, 0.1), (sx * W * 0.5, sy * wbase / 2, wr + wr * 1.05), 'trim', coll, bevel=0.02)
    if 'snorkel' in ex:
        c0 = prof['cabin'][0]
        y = (0.5 - c0[0]) * L - 0.05
        box(f'{name}_snorkel', (0.08, 0.08, H * 0.5), (W * 0.52, y, c0[1] * H + H * 0.1), 'trim', coll)

    # Origine au repère du jeu : roues à z = AXLE_Z
    shift = -(wr) + AXLE_Z
    for o in coll.objects:
        o.location.z += shift
    return coll


def export_car(car_id, out_dir):
    coll = bpy.data.collections[f'VH_{car_id}']
    objs = list(coll.objects)
    for o in objs:
        if o.modifiers:
            apply_all(o)
    # un objet par matériau (moins d'appels de dessin dans le jeu) : on joint tout
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = f'VH_{car_id}'
    # emplacements de matériaux vides ou inutilisés retirés (export propre)
    bpy.ops.object.material_slot_remove_unused()
    bpy.ops.object.select_all(action='DESELECT')
    joined.select_set(True)
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, f'{car_id}.glb')
    bpy.ops.export_scene.gltf(
        filepath=path,
        use_selection=True,
        export_format='GLB',
        export_apply=True,
        export_yup=True,
        export_normals=True,
        export_texcoords=False,
        export_materials='EXPORT',
        export_extras=False,
    )
    tris = sum(len(p.vertices) - 2 for p in joined.data.polygons)
    return {'car': car_id, 'path': path, 'tris': tris, 'bytes': os.path.getsize(path)}


def build_all(out_dir, only=None):
    results = []
    for car_id in CARS:
        if only and car_id not in only:
            continue
        build_car(car_id)
        results.append(export_car(car_id, out_dir))
    return results


if __name__ == '__main__' and '--' in sys.argv:
    args = sys.argv[sys.argv.index('--') + 1:]
    out = args[args.index('--out') + 1] if '--out' in args else 'public/models/cars'
    only = args[args.index('--only') + 1].split(',') if '--only' in args else None
    for r in build_all(out, only):
        print('EXPORT', r)
