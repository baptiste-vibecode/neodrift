# Boîte à outils de modélisation des voitures de NeoDrift (utilisée par build_cars.py).
#
# Méthode :
# - caisse et habitacle : sections transversales (superellipses avec épaule, rentré de bas de caisse
#   et « tumblehome ») définies à quelques stations, interpolées en douceur (Hermite monotone) le long
#   de la voiture, puis reliées en une coque lisse ; passages de roue creusés par booléen ;
# - pare-brise et lunette : faces de l'habitacle choisies par position (vitre, joint noir, montants) ;
# - vitres latérales, optiques, calandres, prises d'air, joints de portes, bandes… : « décalcomanies »
#   épaisses projetées sur la carrosserie par lancer de rayons, qui épousent ses courbes ;
# - ailes élargies, ailerons à profil d'aile, rétroviseurs, échappements : objets séparés.
#
# Repère Blender : Z en haut, avant vers +Y (devient -Z dans Three.js après l'export glTF),
# sol à z = 0 pendant la construction, décalé à la fin pour que l'axe des roues soit à AXLE_Z.

import math

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

AXLE_Z = -0.244  # hauteur des centres de roue dans le repère du jeu (Car.js)
RING = 40  # points par section

# Rôles de matériaux (le jeu remplace chacun par son propre matériau, voir Car.js)
# couleur, rugosité, métal, émission
MATS = {
    'paint': ((0.9, 0.3, 0.1, 1), 0.3, 0.1, 0),
    'glass': ((0.03, 0.04, 0.06, 1), 0.05, 0.2, 0),
    'trim': ((0.025, 0.025, 0.03, 1), 0.55, 0.1, 0),
    'carbon': ((0.06, 0.065, 0.075, 1), 0.25, 0.4, 0),
    'chrome': ((0.85, 0.86, 0.88, 1), 0.12, 1.0, 0),
    'light_head': ((1.0, 0.97, 0.9, 1), 0.2, 0.0, 3.0),
    'lamp': ((0.16, 0.17, 0.2, 1), 0.1, 0.6, 0),
    'light_tail': ((0.65, 0.02, 0.03, 1), 0.3, 0.0, 1.5),
    'amber': ((1.0, 0.45, 0.05, 1), 0.3, 0.0, 0.8),
    'plate': ((0.92, 0.91, 0.87, 1), 0.6, 0.0, 0),
    'accent': ((0.95, 0.42, 0.23, 1), 0.3, 0.1, 0),
    'stripe': ((0.94, 0.93, 0.9, 1), 0.3, 0.05, 0),
}


def material(name):
    m = bpy.data.materials.get(name)
    if m is None:
        m = bpy.data.materials.new(name)
        m.use_nodes = True
    col, rough, metal, emit = MATS[name]
    bsdf = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = col
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if emit:
        bsdf.inputs['Emission Color'].default_value = col
        bsdf.inputs['Emission Strength'].default_value = emit
    m.diffuse_color = col
    return m


# --- Interpolation monotone (Fritsch-Carlson) ------------------------------------------------------

def pchip(xs, ys):
    n = len(xs)
    h = [xs[i + 1] - xs[i] for i in range(n - 1)]
    d = [(ys[i + 1] - ys[i]) / h[i] for i in range(n - 1)]
    m = [0.0] * n
    m[0], m[-1] = d[0], d[-1]
    for i in range(1, n - 1):
        if d[i - 1] * d[i] <= 0:
            m[i] = 0.0
        else:
            w1, w2 = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
            m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i])

    def f(x):
        if x <= xs[0]:
            return ys[0]
        if x >= xs[-1]:
            return ys[-1]
        for i in range(n - 1):
            if xs[i] <= x <= xs[i + 1]:
                hh = h[i]
                t = (x - xs[i]) / hh
                t2, t3 = t * t, t * t * t
                return ((2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * hh * m[i]
                        + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * hh * m[i + 1])
        return ys[-1]
    return f


KEYS = ('zb', 'zt', 'w', 'zs', 'tb', 'tt', 'n')


class Profile:
    """Stations (u, zb, zt, w, zs, tb, tt, n) : u de 0 (avant) à 1 (arrière), hauteurs et largeur totale
    en mètres, zs = hauteur relative de l'épaule (0..1), tb/tt = largeur relative en bas/en haut,
    n = rondeur (2 ellipse, 6 presque carré)."""

    def __init__(self, stations):
        self.u0, self.u1 = stations[0][0], stations[-1][0]
        us = [s[0] for s in stations]
        self.f = {k: pchip(us, [s[i + 1] for s in stations]) for i, k in enumerate(KEYS)}

    def at(self, u):
        return {k: self.f[k](u) for k in KEYS}


def section(p):
    """Points (x, z) d'une section, angle 0 = flanc droit, puis vers le haut.
    Au-dessus et au-dessous de l'épaule, la largeur décroît linéairement avec la hauteur : les deux
    pans se rejoignent en une arête vive (la ligne d'épaule qui accroche la lumière)."""
    zb, zt, w, zs, tb, tt, n = (p[k] for k in KEYS)
    ex = 2 / n
    zS = zb + (zt - zb) * zs
    pts = []
    for i in range(RING):
        a = 2 * math.pi * i / RING
        c, s = math.cos(a), math.sin(a)
        x = math.copysign(abs(c) ** ex, c)
        if s >= 0:
            z = zS + (zt - zS) * abs(s) ** ex
            k = 1 - (1 - tt) * (z - zS) / max(1e-6, zt - zS)
        else:
            z = zS - (zS - zb) * abs(s) ** ex
            k = 1 - (1 - tb) * (zS - z) / max(1e-6, zS - zb)
        pts.append((x * k * w / 2, z))
    return pts


def link(obj, coll):
    coll.objects.link(obj)
    return obj


def to_object(bm, name, coll, mats):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    for m in mats:
        obj.data.materials.append(material(m))
    return link(obj, coll)


def loft(name, prof, L, coll, mats, mat_fn=None, samples=44, shift=0.0):
    """Coque lisse reliant les sections. mat_fn(u, i, centre, normale) -> indice de matériau."""
    bm = bmesh.new()
    rings, us = [], []
    for k in range(samples + 1):
        u = prof.u0 + (prof.u1 - prof.u0) * (0.5 - 0.5 * math.cos(math.pi * k / samples))
        y = (0.5 - u) * L + shift
        rings.append([bm.verts.new((x, y, z)) for (x, z) in section(prof.at(u))])
        us.append(u)
    meta = []
    for k in range(samples):
        a, b = rings[k], rings[k + 1]
        for i in range(RING):
            j = (i + 1) % RING
            f = bm.faces.new((a[i], a[j], b[j], b[i]))
            meta.append((f, (us[k] + us[k + 1]) / 2, i))
    for ring, rev in ((rings[0], True), (rings[-1], False)):
        c = bm.verts.new(sum((v.co for v in ring), Vector()) / len(ring))
        for i in range(RING):
            j = (i + 1) % RING
            bm.faces.new((ring[j], ring[i], c) if rev else (ring[i], ring[j], c))
    bm.normal_update()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    if mat_fn:
        for f, u, i in meta:
            f.material_index = mat_fn(u, i, f.calc_center_median(), f.normal)
    return to_object(bm, name, coll, mats)


def activate(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def apply_all(obj):
    activate(obj)
    for mod in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=mod.name)


def shade(obj, angle=40):
    activate(obj)
    try:
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle))
    except (AttributeError, RuntimeError, TypeError):
        bpy.ops.object.shade_auto_smooth(angle=math.radians(angle))


def boolean(obj, cutter, op='DIFFERENCE'):
    mod = obj.modifiers.new('bool', 'BOOLEAN')
    mod.operation = op
    mod.object = cutter
    try:
        mod.solver = 'EXACT'
    except TypeError:
        pass
    try:
        mod.material_mode = 'TRANSFER'
    except (AttributeError, TypeError):
        pass
    apply_all(obj)
    bpy.data.objects.remove(cutter, do_unlink=True)


def bvh(obj):
    dg = bpy.context.evaluated_depsgraph_get()
    return BVHTree.FromObject(obj, dg)


# --- Primitives -------------------------------------------------------------------------------------

def box(name, size, loc, mat, coll, bevel=0.0, rot=(0, 0, 0), segs=2):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    obj = to_object(bm, name, coll, [mat])
    obj.location = loc
    obj.rotation_euler = rot
    if bevel > 0:
        mod = obj.modifiers.new('bevel', 'BEVEL')
        mod.width = bevel
        mod.segments = segs
        mod.limit_method = 'ANGLE'
    return obj


def cylinder(name, r, depth, loc, mat, coll, axis='X', verts=20, r2=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=verts, radius1=r, radius2=r if r2 is None else r2, depth=depth)
    obj = to_object(bm, name, coll, [mat])
    obj.location = loc
    if axis == 'X':
        obj.rotation_euler = (0, math.pi / 2, 0)
    elif axis == 'Y':
        obj.rotation_euler = (math.pi / 2, 0, 0)
    return obj


def ellipsoid(name, size, loc, mat, coll, n=2.6, rot=(0, 0, 0), seg=12):
    """Superellipsoïde (rétroviseurs, phares additionnels…)."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=seg // 2, radius=1.0)
    ex = 2 / n
    for v in bm.verts:
        x, y, z = v.co
        v.co = Vector((math.copysign(abs(x) ** ex, x) * size[0] / 2, math.copysign(abs(y) ** ex, y) * size[1] / 2,
                       math.copysign(abs(z) ** ex, z) * size[2] / 2))
    obj = to_object(bm, name, coll, [mat])
    obj.location = loc
    obj.rotation_euler = rot
    return obj


def wing(name, span, chord, thick, center, aoa, mat, coll, sweep=0.0):
    """Aileron à profil d'aile (NACA symétrique), envergure selon X, bord d'attaque vers +Y."""
    bm = bmesh.new()
    n = 14
    sec = []
    for k in range(n + 1):
        s = 1 - math.cos(math.pi * k / n) * 0.5 - 0.5  # 0..1, resserré aux bords
        yt = 5 * thick * (0.2969 * math.sqrt(s) - 0.126 * s - 0.3516 * s ** 2 + 0.2843 * s ** 3 - 0.1015 * s ** 4)
        sec.append((chord / 2 - s * chord, yt))
    loop = [(y, z) for (y, z) in sec] + [(y, -z) for (y, z) in reversed(sec[1:-1])]
    rings = []
    for x in (-span / 2, span / 2):
        dy = -abs(x) / (span / 2) * sweep
        rings.append([bm.verts.new((x, y + dy, z)) for (y, z) in loop])
    m = len(loop)
    for i in range(m):
        j = (i + 1) % m
        bm.faces.new((rings[0][i], rings[0][j], rings[1][j], rings[1][i]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    obj = to_object(bm, name, coll, [mat])
    obj.location = center
    obj.rotation_euler = (math.radians(-aoa), 0, 0)
    return obj


# --- Décalcomanies projetées -----------------------------------------------------------------------

def _resample(poly, step, closed=True):
    out = []
    pairs = list(zip(poly, poly[1:] + poly[:1])) if closed else list(zip(poly, poly[1:]))
    for a, b in pairs:
        n = max(1, int((b - a).length / step))
        for k in range(n):
            out.append(a.lerp(b, k / n))
    if not closed:
        out.append(poly[-1])
    return out


def _cast(targets, p, D, reach=6.5):
    best = None
    for t in targets:
        hit = t.ray_cast(p - D * 1.5, D, 1.5 + reach)
        if hit[0] is not None and (best is None or hit[3] < best[3]):
            best = hit
    if best is None:
        return None
    nrm = best[1] if best[1].dot(D) < 0 else -best[1]
    return best[0], nrm


def _finish_decal(bm, name, mat, coll, D, thick):
    bm.normal_update()
    for f in bm.faces:
        if f.normal.dot(D) > 0:
            f.normal_flip()
    obj = to_object(bm, name, coll, [mat])
    if thick > 0:
        mod = obj.modifiers.new('solid', 'SOLIDIFY')
        mod.thickness = thick
        mod.offset = -1
        mod.use_rim = True
    return obj


def _sag(targets, D, quads, reach):
    """Enfoncement maximal de la surface à travers les faces (surface bombée entre deux sommets)."""
    worst = 0.0
    for q in quads:
        probes = [sum(q, Vector()) / len(q)] + [(q[i] + q[(i + 1) % len(q)]) / 2 for i in range(len(q))]
        for mid in probes:
            h = _cast(targets, mid, D, reach)
            if h:
                d = (mid - h[0]).dot(D)
                if d < 0.04:  # au-delà : autre surface (bord, ouverture), pas un bombé
                    worst = max(worst, d)
    return worst


# densités essayées de la plus légère à la plus fine (pas du contour, nombre d'anneaux)
DENSITIES = [(0.09, 2), (0.065, 3), (0.05, 4), (0.04, 6), (0.032, 8)]


def decal(name, poly, D, mat, targets, coll, offset=0.006, thick=0.0, step=None, rings=None, reach=6.5):
    """Surface projetée selon la direction D. poly : contour 3D approximatif (proche de la surface).
    La densité s'adapte à la courbure : juste assez de sommets pour que la surface ne perce pas."""
    D = Vector(D).normalized()
    base = [Vector(p) for p in poly]
    tries = [(step, rings or 2)] if step else DENSITIES
    for (st, rg) in tries:
        outline = _resample(base, st)
        c = sum(outline, Vector()) / len(outline)
        layers = [[c + (p - c) * (1 - r / rg) for p in outline] for r in range(rg)]
        hits = [[_cast(targets, p, D, reach) for p in layer] for layer in layers]
        hc = _cast(targets, c, D, reach)
        m = len(outline)
        quads = []
        for k in range(rg - 1):
            for i in range(m):
                j = (i + 1) % m
                q = [hits[k][i], hits[k][j], hits[k + 1][j], hits[k + 1][i]]
                if all(q):
                    quads.append([h[0] for h in q])
        if hc:
            for i in range(m):
                j = (i + 1) % m
                if hits[-1][i] and hits[-1][j]:
                    quads.append([hits[-1][i][0], hits[-1][j][0], hc[0]])
        if _sag(targets, D, quads, reach) < offset * 0.8:
            break
    bm = bmesh.new()
    vl = [[None if h is None else bm.verts.new(h[0] + h[1] * offset) for h in layer] for layer in hits]
    vc = None if hc is None else bm.verts.new(hc[0] + hc[1] * offset)
    for k in range(rg - 1):
        a, b = vl[k], vl[k + 1]
        for i in range(m):
            j = (i + 1) % m
            q = [a[i], a[j], b[j], b[i]]
            if all(q):
                bm.faces.new(q)
    if vc:
        for i in range(m):
            j = (i + 1) % m
            if vl[-1][i] and vl[-1][j]:
                bm.faces.new((vl[-1][i], vl[-1][j], vc))
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context='VERTS')
    return _finish_decal(bm, name, mat, coll, D, thick)


def strip(name, path, width, D, mat, targets, coll, offset=0.006, thick=0.0, step=None, closed=False, reach=6.5):
    """Bande projetée le long d'un chemin (joints de portes, filets, barres lumineuses)."""
    D = Vector(D).normalized()
    base = [Vector(p) for p in path]
    for st in ([step] if step else (0.1, 0.06, 0.04)):
        pts = _resample(base, st, closed)
        n = len(pts)
        left, right = [], []
        for k in range(n):
            a = pts[(k - 1) % n] if closed else pts[max(0, k - 1)]
            b = pts[(k + 1) % n] if closed else pts[min(n - 1, k + 1)]
            side = (b - a).cross(D).normalized() * (width / 2)
            left.append(_cast(targets, pts[k] + side, D, reach))
            right.append(_cast(targets, pts[k] - side, D, reach))
        rng = list(range(n)) if closed else list(range(n - 1))
        quads = []
        for k in rng:
            j = (k + 1) % n
            q = [left[k], left[j], right[j], right[k]]
            if all(q):
                quads.append([h[0] for h in q])
        if _sag(targets, D, quads, reach) < offset * 0.8:
            break
    bm = bmesh.new()
    L = [None if h is None else bm.verts.new(h[0] + h[1] * offset) for h in left]
    Rr = [None if h is None else bm.verts.new(h[0] + h[1] * offset) for h in right]
    for k in rng:
        j = (k + 1) % n
        q = [L[k], L[j], Rr[j], Rr[k]]
        if all(q):
            bm.faces.new(q)
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context='VERTS')
    return _finish_decal(bm, name, mat, coll, D, thick)


def ring_outline(cx, cz, rx, rz, y, n=20):
    """Contour elliptique dans le plan X-Z à la profondeur y (phares ronds, échappements…)."""
    return [(cx + rx * math.cos(2 * math.pi * k / n), y, cz + rz * math.sin(2 * math.pi * k / n)) for k in range(n)]


def mirror_pts(pts):
    return [(-x, y, z) for (x, y, z) in pts]


def mirror_d(D):
    return (-D[0], D[1], D[2])


def offset_poly(poly, d):
    """Décale un polygone 2D (y, z) vers l'extérieur de d (contour orienté quelconque)."""
    n = len(poly)
    area = sum(poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1] for i in range(n))
    sgn = 1 if area > 0 else -1
    out = []
    for i in range(n):
        p0, p1, p2 = Vector(poly[i - 1]), Vector(poly[i]), Vector(poly[(i + 1) % n])
        e1 = (p1 - p0).normalized()
        e2 = (p2 - p1).normalized()
        n1 = Vector((e1.y, -e1.x)) * sgn
        n2 = Vector((e2.y, -e2.x)) * sgn
        nb = (n1 + n2)
        if nb.length < 1e-6:
            nb = n1
        nb.normalize()
        cosh = max(0.35, nb.dot(n1))
        p = p1 + nb * (d / cosh)
        out.append((p.x, p.y))
    return out


def clip_half(poly, a, b, c):
    """Sutherland-Hodgman : garde les points où a*y + b*z + c >= 0."""
    out = []
    n = len(poly)
    for i in range(n):
        p, q = poly[i], poly[(i + 1) % n]
        fp = a * p[0] + b * p[1] + c
        fq = a * q[0] + b * q[1] + c
        if fp >= 0:
            out.append(p)
        if (fp >= 0) != (fq >= 0):
            t = fp / (fp - fq)
            out.append((p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t))
    return out


def clip_line(poly, p0, p1, keep_side):
    """Coupe par la droite (p0 -> p1) dans le plan (y, z) ; keep_side = +1 ou -1."""
    (y0, z0), (y1, z1) = p0, p1
    a, b = -(z1 - z0), (y1 - y0)
    c = -(a * y0 + b * z0)
    return clip_half(poly, a * keep_side, b * keep_side, c * keep_side)


# --- Ailes élargies --------------------------------------------------------------------------------

def arch_lip(name, y0, z0, r_in, depth, out, side, mat, targets, coll, a0=8, a1=172, segs=26, flat=0.0):
    """Lèvre d'aile autour d'un passage de roue, collée au flanc (trouvé par lancer de rayons).
    depth : largeur radiale de la lèvre ; out : saillie vers l'extérieur ; flat : bas de lèvre droit."""
    bm = bmesh.new()
    secs = []
    last_x = None
    for k in range(segs + 1):
        a = math.radians(a0 + (a1 - a0) * k / segs)
        cy, cz = math.cos(a), math.sin(a)
        r_mid = r_in + depth * 0.8
        p = Vector((side * 3.0, y0 + r_mid * cy, z0 + r_mid * cz))
        h = _cast(targets, p, Vector((-side, 0, 0)))
        xs = h[0].x if h else last_x
        if xs is None:
            continue
        last_x = xs
        prof = [(xs - side * 0.05, r_in + depth), (xs + side * out * 0.5, r_in + depth * 0.55),
                (xs + side * out, r_in + 0.01), (xs + side * out * 0.6, r_in - 0.005), (xs - side * 0.05, r_in - 0.005)]
        secs.append([bm.verts.new((x, y0 + r * cy, z0 + r * cz)) for (x, r) in prof])
    for a, b in zip(secs, secs[1:]):
        m = len(a)
        for i in range(m):
            j = (i + 1) % m
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(secs[0])
    bm.faces.new(list(reversed(secs[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return to_object(bm, name, coll, [mat])
