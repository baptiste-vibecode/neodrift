# Construction du kit de décor de NeoDrift dans Blender : maisons, commerces, monuments, ferme,
# chalets, lac, zone industrielle, mobilier urbain, arbres et rochers.
#
# Tout est modélisé en vraie 3D (fenêtres avec cadres, appuis et volets, portes, toits avec
# débords, cheminées, balcons, garde-corps…) à partir de formes simples assemblées dans bmesh,
# puis exporté dans UN seul fichier : public/models/world/kit.glb.
#
# Repère : on écrit tout dans le repère du jeu (X à droite, Y en haut, Z vers l'avant / le sud),
# converti en repère Blender (x, -z, y) ; l'export glTF (+Y en haut) rend les coordonnées du jeu.
# Chaque modèle a son origine au sol, au centre de son emprise, façade principale vers +Z.
#
# Matériaux = rôles lus par le jeu (src/world/kit.js) : la plupart gardent leur couleur ;
# « wall », « roof », « shutter », « awning » sont recolorés pour chaque bâtiment ;
# « glass » / « glassB » s'allument au hasard ; « glow » est lumineux (lampes).
#
# Usage, dans une session Blender connectée :
#   exec(open(r'<chemin>/tools/blender/build_world.py').read()); build_all(r'<chemin>/public/models/world')
# ou en ligne de commande :
#   blender --background --python tools/blender/build_world.py -- --out public/models/world

import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

# --- Palette (rôle -> couleur sRGB, rugosité, métal, émission) ------------------------------------

ROLES = {
    'wall': ('#EDE3D1', 0.9, 0.0),
    'stone': ('#A39C90', 0.95, 0.0),
    'stoneDark': ('#7F786E', 0.95, 0.0),
    'roof': ('#7A3B2E', 0.8, 0.0),
    'trim': ('#F1ECE2', 0.8, 0.0),
    'glass': ('#2C3442', 0.2, 0.3),
    'glassB': ('#334055', 0.2, 0.3),
    'door': ('#4A3A32', 0.7, 0.0),
    'shutter': ('#6BA368', 0.8, 0.0),
    'awning': ('#F26B3A', 0.9, 0.0),
    'wood': ('#8A6040', 0.9, 0.0),
    'darkwood': ('#5A3E2A', 0.9, 0.0),
    'metal': ('#5A5D66', 0.5, 0.6),
    'steel': ('#A3A8B0', 0.4, 0.7),
    'dark': ('#2A2C33', 0.7, 0.0),
    'concrete': ('#B9B4AA', 0.95, 0.0),
    'asphalt': ('#3A3A40', 0.95, 0.0),
    'brick': ('#A4553F', 0.9, 0.0),
    'accent': ('#F26B3A', 0.6, 0.0),
    'barn': ('#A8413A', 0.9, 0.0),
    'white': ('#F3EFE6', 0.8, 0.0),
    'yellow': ('#E9B93A', 0.7, 0.0),
    'blue': ('#2F5DA8', 0.7, 0.0),
    'red': ('#C8372F', 0.7, 0.0),
    'leaf': ('#4B8A55', 0.9, 0.0),
    'leafLight': ('#6BA368', 0.9, 0.0),
    'leafDark': ('#3B6F45', 0.9, 0.0),
    'pine': ('#3F7A4C', 0.9, 0.0),
    'pineLight': ('#5A9A5E', 0.9, 0.0),
    'birchLeaf': ('#8DBA5E', 0.9, 0.0),
    'trunk': ('#6B4A35', 0.9, 0.0),
    'birch': ('#E8E4DA', 0.9, 0.0),
    'rock': ('#8A8A90', 0.95, 0.0),
    'water': ('#4F86A8', 0.1, 0.0),
    'hay': ('#D9B45A', 0.95, 0.0),
    'soil': ('#6E5440', 0.95, 0.0),
    'flowerR': ('#E05A5A', 0.9, 0.0),
    'flowerY': ('#F2D14A', 0.9, 0.0),
    'flowerW': ('#F5F1EA', 0.9, 0.0),
    'sign': ('#1D1F24', 0.6, 0.0),
    'glow': ('#FFE2A8', 0.5, 0.0),
}


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_rgba(h):
    h = h.lstrip('#')
    return tuple(srgb_to_linear(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4)) + (1.0,)


def material(role):
    m = bpy.data.materials.get(role)
    if m is None:
        m = bpy.data.materials.new(role)
    m.use_nodes = True
    col, rough, metal = ROLES[role]
    rgba = hex_rgba(col)
    bsdf = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = rgba
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if role == 'glow':
        bsdf.inputs['Emission Color'].default_value = rgba
        bsdf.inputs['Emission Strength'].default_value = 3.0
    m.diffuse_color = rgba
    return m


# --- Constructeur de modèle ----------------------------------------------------------------------


def g2b(p):
    """Repère du jeu -> repère Blender."""
    return Vector((p[0], -p[2], p[1]))


def rot_y(x, z, a):
    c, s = math.cos(a), math.sin(a)
    return x * c + z * s, -x * s + z * c


class Asset:
    """Un modèle : un bmesh unique, un emplacement de matériau par rôle."""

    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.roles = []
        self.frames = []  # pile de repères locaux (ox, oy, oz, ry)

    # repères locaux -------------------------------------------------------------
    class _Frame:
        def __init__(self, asset, f):
            self.asset, self.f = asset, f

        def __enter__(self):
            self.asset.frames.append(self.f)
            return self.asset

        def __exit__(self, *a):
            self.asset.frames.pop()

    def at(self, x=0.0, y=0.0, z=0.0, ry=0.0):
        return Asset._Frame(self, (x, y, z, ry))

    def tf(self, p):
        x, y, z = p
        for ox, oy, oz, ry in reversed(self.frames):
            x, z = rot_y(x, z, ry)
            x, y, z = x + ox, y + oy, z + oz
        return (x, y, z)

    def total_ry(self):
        return sum(f[3] for f in self.frames)

    def mi(self, role):
        if role not in self.roles:
            self.roles.append(role)
        return self.roles.index(role)

    # primitives -----------------------------------------------------------------
    def _faces(self, verts, faces, role):
        idx = self.mi(role)
        out = []
        for f in faces:
            try:
                face = self.bm.faces.new([verts[i] for i in f])
            except ValueError:
                continue
            face.material_index = idx
            out.append(face)
        bmesh.ops.recalc_face_normals(self.bm, faces=out)
        return out

    def hexa(self, pts, role):
        """Solide à 8 sommets : 4 du bas puis 4 du haut, dans le même ordre (repère local)."""
        verts = [self.bm.verts.new(g2b(self.tf(p))) for p in pts]
        faces = [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
        return self._faces(verts, faces, role)

    def box(self, cx, cy, cz, sx, sy, sz, role, ry=0.0):
        hx, hy, hz = sx / 2, sy / 2, sz / 2
        pts = []
        for y in (-hy, hy):
            for x, z in ((-hx, -hz), (hx, -hz), (hx, hz), (-hx, hz)):
                rx, rz = rot_y(x, z, ry)
                pts.append((cx + rx, cy + y, cz + rz))
        return self.hexa(pts, role)

    def boxy(self, x0, y0, z0, x1, y1, z1, role):
        """Boîte définie par ses coins min / max."""
        return self.box((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, abs(x1 - x0), abs(y1 - y0), abs(z1 - z0), role)

    def prism_x(self, profile, x0, x1, role):
        """Profil (z, y) extrudé le long de X."""
        n = len(profile)
        verts = [self.bm.verts.new(g2b(self.tf((x, y, z)))) for x in (x0, x1) for z, y in profile]
        faces = [tuple(range(n)), tuple(range(n, 2 * n))]
        faces += [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
        return self._faces(verts, faces, role)

    def prism_z(self, profile, z0, z1, role):
        """Profil (x, y) extrudé le long de Z."""
        n = len(profile)
        verts = [self.bm.verts.new(g2b(self.tf((x, y, z)))) for z in (z0, z1) for x, y in profile]
        faces = [tuple(range(n)), tuple(range(n, 2 * n))]
        faces += [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
        return self._faces(verts, faces, role)

    def _matrix(self, cx, cy, cz, axis='y', ry=0.0, scale=(1, 1, 1)):
        p = g2b(self.tf((cx, cy, cz)))
        m = Matrix.Translation(p) @ Matrix.Rotation(self.total_ry() + ry, 4, 'Z')
        if axis == 'x':
            m = m @ Matrix.Rotation(math.pi / 2, 4, 'Y')
        elif axis == 'z':
            m = m @ Matrix.Rotation(math.pi / 2, 4, 'X')
        return m @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1))

    def _tag_new(self, verts, role):
        idx = self.mi(role)
        faces = {f for v in verts for f in v.link_faces}
        for f in faces:
            f.material_index = idx
        return faces

    def cyl(self, cx, cy, cz, r, h, role, segs=8, r2=None, axis='y', ry=0.0):
        """Cylindre (ou tronc de cône) centré en (cx, cy, cz), axe vertical par défaut."""
        res = bmesh.ops.create_cone(
            self.bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r,
            radius2=r if r2 is None else r2, depth=h, matrix=self._matrix(cx, cy, cz, axis, ry),
        )
        return self._tag_new(res['verts'], role)

    def cone(self, cx, cy, cz, r, h, role, segs=8):
        res = bmesh.ops.create_cone(
            self.bm, cap_ends=True, cap_tris=True, segments=segs, radius1=r, radius2=0.0,
            depth=h, matrix=self._matrix(cx, cy, cz),
        )
        return self._tag_new(res['verts'], role)

    def ico(self, cx, cy, cz, r, role, sub=1, scale=(1, 1, 1), jitter=0.0, seed=0):
        res = bmesh.ops.create_icosphere(
            self.bm, subdivisions=sub, radius=r,
            matrix=self._matrix(cx, cy, cz, scale=(scale[0], scale[2], scale[1])),
        )
        if jitter:
            rnd = random.Random(seed)
            c = g2b(self.tf((cx, cy, cz)))
            for v in res['verts']:
                d = v.co - c
                v.co = c + d * (1 + (rnd.random() - 0.5) * jitter)
        return self._tag_new(res['verts'], role)

    def hull(self, pts, role):
        """Enveloppe convexe d'un nuage de points (rochers, toits en croupe…)."""
        verts = [self.bm.verts.new(g2b(self.tf(p))) for p in pts]
        res = bmesh.ops.convex_hull(self.bm, input=verts)
        junk = list({g for g in res['geom_interior'] + res['geom_unused'] if isinstance(g, bmesh.types.BMVert) and g.is_valid})
        if junk:
            bmesh.ops.delete(self.bm, geom=junk, context='VERTS')
        faces = [g for g in res['geom'] if isinstance(g, bmesh.types.BMFace)]
        idx = self.mi(role)
        for f in faces:
            f.material_index = idx
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        return faces

    def finish(self, coll, loc=(0, 0, 0)):
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        self.bm.free()
        for r in self.roles:
            me.materials.append(material(r))
        ob = bpy.data.objects.new(self.name, me)
        coll.objects.link(ob)
        ob.location = loc
        for p in me.polygons:
            p.use_smooth = False
        return ob


# --- Éléments d'architecture (dans un repère « mur » : façade en z = 0, extérieur vers +Z) --------


def window(a, x, y, w=1.1, h=1.3, shutters=False, glass='glass', frame='trim', sill='trim', bars=True):
    a.box(x, y, 0.02, w, h, 0.06, glass)
    t = 0.11
    a.box(x, y + h / 2 + t / 2, 0.07, w + 2 * t, t, 0.14, frame)
    a.box(x, y - h / 2 - t / 2, 0.07, w + 2 * t, t, 0.14, frame)
    a.box(x - w / 2 - t / 2, y, 0.07, t, h, 0.14, frame)
    a.box(x + w / 2 + t / 2, y, 0.07, t, h, 0.14, frame)
    if bars:
        a.box(x, y, 0.06, 0.06, h, 0.06, frame)
        a.box(x, y + h * 0.12, 0.06, w, 0.06, 0.06, frame)
    a.box(x, y - h / 2 - t - 0.05, 0.16, w + 0.4, 0.1, 0.3, sill)
    if shutters:
        sw = w / 2 + 0.05
        for s in (-1, 1):
            a.box(x + s * (w / 2 + t + sw / 2 + 0.04), y, 0.06, sw, h + 0.1, 0.07, 'shutter')
            a.box(x + s * (w / 2 + t + sw / 2 + 0.04), y, 0.11, sw * 0.8, 0.07, 0.03, 'shutter')


def door(a, x, w=1.2, h=2.3, role='door', step=True, canopy=False, glass_top=True):
    a.box(x, h / 2, 0.03, w, h, 0.08, role)
    t = 0.13
    a.box(x, h + t / 2, 0.07, w + 2 * t, t, 0.16, 'trim')
    a.box(x - w / 2 - t / 2, h / 2, 0.07, t, h, 0.16, 'trim')
    a.box(x + w / 2 + t / 2, h / 2, 0.07, t, h, 0.16, 'trim')
    if glass_top:
        a.box(x, h * 0.78, 0.075, w * 0.6, h * 0.22, 0.04, 'glass')
    a.box(x + w * 0.32, h * 0.47, 0.11, 0.08, 0.08, 0.08, 'steel')
    if step:
        a.box(x, -0.05, 0.45, w + 0.8, 0.3, 0.9, 'stone')
    if canopy:
        a.box(x, h + 0.45, 0.6, w + 1.0, 0.12, 1.2, 'roof')
        for s in (-1, 1):
            a.hexa(
                [(x + s * (w / 2 + 0.3), h + 0.39, 0.02), (x + s * (w / 2 + 0.38), h + 0.39, 0.02),
                 (x + s * (w / 2 + 0.38), h + 0.39, 0.9), (x + s * (w / 2 + 0.3), h + 0.39, 0.9),
                 (x + s * (w / 2 + 0.3), h - 0.3, 0.02), (x + s * (w / 2 + 0.38), h - 0.3, 0.02),
                 (x + s * (w / 2 + 0.38), h - 0.3, 0.1), (x + s * (w / 2 + 0.3), h - 0.3, 0.1)],
                'trim')


def railing(a, x0, x1, y, z, h=1.0, role='metal', step=0.5, ry=0.0):
    """Garde-corps le long de X (dans le repère courant), à la profondeur z."""
    with a.at(0, 0, 0, ry):
        n = max(1, int(round((x1 - x0) / step)))
        for i in range(n + 1):
            a.box(x0 + (x1 - x0) * i / n, y + h / 2, z, 0.05, h, 0.05, role)
        a.box((x0 + x1) / 2, y + h, z, x1 - x0 + 0.08, 0.07, 0.09, role)
        a.box((x0 + x1) / 2, y + 0.12, z, x1 - x0, 0.05, 0.05, role)


def gable_roof(a, w, d, y0, rise, ov=0.5, ovx=0.4, thick=0.22, role='roof', gable='wall', ridge='x'):
    """Toit à deux pans : deux pans épais, remplissage des pignons et faîtage. Faîtage le long de X."""
    if ridge == 'z':
        with a.at(0, 0, 0, math.pi / 2):
            return gable_roof(a, d, w, y0, rise, ov, ovx, thick, role, gable, 'x')
    k = rise / (d / 2)
    ye = y0 - ov * k
    ze = d / 2 + ov
    xa, xb = -w / 2 - ovx, w / 2 + ovx
    for s in (-1, 1):
        z_e, z_r = s * ze, 0.0
        a.hexa(
            [(xa, ye, z_e), (xb, ye, z_e), (xb, y0 + rise, z_r), (xa, y0 + rise, z_r),
             (xa, ye + thick, z_e), (xb, ye + thick, z_e), (xb, y0 + rise + thick, z_r), (xa, y0 + rise + thick, z_r)],
            role)
    a.prism_x([(-d / 2, y0), (d / 2, y0), (0, y0 + rise - 0.05)], -w / 2, w / 2, gable)
    a.box(0, y0 + rise + thick + 0.06, 0, xb - xa + 0.1, 0.16, 0.36, role)


def hip_roof(a, w, d, y0, rise, ov=0.55, role='roof'):
    hw, hd = w / 2 + ov, d / 2 + ov
    r = max(0.0, w / 2 - d / 2)
    k = rise / hd
    pts = [(-hw, y0 - 0.0, -hd), (hw, y0, -hd), (hw, y0, hd), (-hw, y0, hd),
           (-hw, y0 - 0.25, -hd), (hw, y0 - 0.25, -hd), (hw, y0 - 0.25, hd), (-hw, y0 - 0.25, hd),
           (-r, y0 + rise, 0), (r, y0 + rise, 0)]
    a.hull(pts, role)
    return k


def chimney(a, x, z, y0, h, w=0.8, role='brick'):
    a.box(x, y0 + h / 2, z, w, h, w, role)
    a.box(x, y0 + h + 0.08, z, w + 0.2, 0.16, w + 0.2, 'stoneDark')
    a.box(x, y0 + h + 0.3, z, w * 0.4, 0.3, w * 0.4, 'dark')


def plinth(a, w, d, h=0.6, role='stone', depth=2.5):
    """Soubassement qui descend dans le sol (pour les terrains en pente)."""
    a.box(0, (h - depth) / 2, 0, w + 0.16, h + depth, d + 0.16, role)


def walls(a, w, d, h, role='wall', y0=0.0):
    a.box(0, y0 + h / 2, 0, w, h, d, role)


def faces_of(w, d):
    """Repères des quatre façades : (x, z, ry, largeur). Avant (+Z), arrière, gauche, droite."""
    return {
        'front': (0, d / 2, 0.0, w),
        'back': (0, -d / 2, math.pi, w),
        'left': (-w / 2, 0, -math.pi / 2, d),
        'right': (w / 2, 0, math.pi / 2, d),
    }


def on_face(a, w, d, side):
    x, z, ry, _ = faces_of(w, d)[side]
    return a.at(x, 0, z, ry)


def cornice(a, w, d, y, role='trim', t=0.25, depth=0.25):
    a.box(0, y, 0, w + 2 * depth, t, d + 2 * depth, role)


# --- Maisons --------------------------------------------------------------------------------------


def house_a(coll):
    """Maison de village à étage, toit à deux pans, cheminée, auvent sur la porte, volets."""
    a = Asset('house_a')
    w, d, h = 10.0, 8.0, 6.0
    plinth(a, w, d)
    walls(a, w, d, h)
    a.box(0, 3.0, 0, w + 0.12, 0.18, d + 0.12, 'trim')  # bandeau d'étage
    for x in (-w / 2 + 0.15, w / 2 - 0.15):  # chaînages d'angle
        for z in (-d / 2 + 0.15, d / 2 - 0.15):
            a.box(x, h / 2, z, 0.42, h, 0.42, 'stone')
    with on_face(a, w, d, 'front'):
        door(a, 0, canopy=True)
        for x in (-3.0, 3.0):
            window(a, x, 1.6, shutters=True)
        for x in (-3.0, 0.0, 3.0):
            window(a, x, 4.5, shutters=True)
    with on_face(a, w, d, 'back'):
        for x in (-3.0, 3.0):
            window(a, x, 1.6, shutters=True)
            window(a, x, 4.5, shutters=True)
        door(a, 0, w=1.0, glass_top=False)
    for side in ('left', 'right'):
        with on_face(a, w, d, side):
            window(a, 0, 1.6, w=0.9)
            window(a, 0, 4.5, w=0.9)
            window(a, 0, 7.2, w=0.7, h=0.8, bars=False)
    gable_roof(a, w, d, h, 3.2)
    chimney(a, 2.8, -1.2, h + 1.0, 3.4)
    a.box(-w / 2 - 0.05, 0.9, d / 2 - 1.0, 0.08, 1.8, 0.08, 'metal')  # descente de gouttière
    return a.finish(coll)


def house_b(coll):
    """Maison basse à toit en croupe, lucarnes et porche à colonnes."""
    a = Asset('house_b')
    w, d, h = 12.0, 9.0, 3.6
    plinth(a, w, d)
    walls(a, w, d, h)
    with on_face(a, w, d, 'front'):
        door(a, 0, w=1.3)
        for x in (-4.4, -2.2, 2.2, 4.4):
            window(a, x, 1.7, w=1.0, h=1.4, shutters=x in (-4.4, 4.4))
        # porche : terrasse, colonnes, toit en appentis
        a.box(0, 0.05, 1.2, 6.4, 0.5, 2.4, 'stone')
        for x in (-2.9, -1.0, 1.0, 2.9):
            a.cyl(x, 1.75, 2.1, 0.14, 3.0, 'trim', segs=8)
            a.box(x, 0.38, 2.1, 0.4, 0.16, 0.4, 'trim')
        a.hexa([(-3.4, 3.15, 0), (3.4, 3.15, 0), (3.4, 2.95, 2.7), (-3.4, 2.95, 2.7),
                (-3.4, 3.45, 0), (3.4, 3.45, 0), (3.4, 3.2, 2.7), (-3.4, 3.2, 2.7)], 'roof')
        railing(a, -3.1, -0.9, 0.3, 2.25, h=0.8, role='trim', step=0.4)
        railing(a, 0.9, 3.1, 0.3, 2.25, h=0.8, role='trim', step=0.4)
    with on_face(a, w, d, 'back'):
        for x in (-4.0, -1.2, 1.6, 4.2):
            window(a, x, 1.7, w=1.0, h=1.3)
    for side in ('left', 'right'):
        with on_face(a, w, d, side):
            window(a, -1.8, 1.7, w=1.0)
            window(a, 1.8, 1.7, w=1.0)
    hip_roof(a, w, d, h, 3.4)
    for x in (-3.0, 3.0):  # lucarnes
        with a.at(x, 0, d / 2 - 1.6):
            a.box(0, h + 1.2, 0, 1.6, 1.9, 2.2, 'wall')
            with a.at(0, 0, 1.1):
                window(a, 0, h + 1.15, w=0.8, h=0.9, bars=False)
            gable_roof(a, 1.6, 2.2, h + 2.15, 0.8, ov=0.18, ovx=0.12, thick=0.14, ridge='z')
    chimney(a, -3.6, -1.6, h + 1.4, 3.0, role='stone')
    return a.finish(coll)


def house_c(coll):
    """Maison de ville à trois niveaux, toit plat, balcon en fer forgé, corniche."""
    a = Asset('house_c')
    w, d, h = 9.0, 9.0, 9.6
    plinth(a, w, d)
    walls(a, w, d, h)
    a.box(0, 1.6, 0, w + 0.1, 3.2, d + 0.1, 'stone')  # rez-de-chaussée en pierre
    for y in (3.2, 6.4):
        a.box(0, y, 0, w + 0.14, 0.16, d + 0.14, 'trim')
    cornice(a, w, d, h + 0.1, t=0.35, depth=0.3)
    a.box(0, h + 0.65, 0, w, 0.8, d, 'wall')  # acrotère
    a.box(0, h + 1.08, 0, w + 0.2, 0.1, d + 0.2, 'trim')
    with on_face(a, w, d, 'front'):
        door(a, -2.6, w=1.3, h=2.5)
        window(a, 1.6, 1.6, w=2.6, h=1.6)
        for x in (-2.6, 2.6):
            window(a, x, 4.6, w=1.2, h=2.2, shutters=True)
            window(a, x, 7.8, w=1.1, h=1.5, shutters=True)
        a.box(0, 3.55, 0.6, 7.4, 0.2, 1.2, 'stone')  # balcon
        railing(a, -3.6, 3.6, 3.65, 1.15, h=1.0, role='dark', step=0.3)
        for s in (-1, 1):
            with a.at(s * 3.6, 0, 0, 0):
                a.box(0, 3.65 + 0.5, 0.6, 0.05, 1.0, 1.1, 'dark')
    with on_face(a, w, d, 'back'):
        for x in (-2.2, 2.2):
            for y in (1.6, 4.6, 7.8):
                window(a, x, y, w=1.1, h=1.4)
    for side in ('left', 'right'):
        with on_face(a, w, d, side):
            window(a, 0, 4.6, w=0.9, h=1.3)
            window(a, 0, 7.8, w=0.9, h=1.3)
    a.box(2.2, h + 1.6, -1.5, 1.6, 1.0, 1.2, 'steel')  # climatiseur
    a.box(-2.0, h + 1.3, -2.0, 1.8, 0.3, 1.8, 'glass')  # verrière
    a.cyl(3.0, h + 2.5, 2.8, 0.04, 3.0, 'metal', segs=4)  # antenne
    a.box(3.0, h + 3.4, 2.8, 1.0, 0.05, 0.05, 'metal')
    return a.finish(coll)


def house_d(coll):
    """Pavillon avec garage accolé (porte basculante), toit à deux pans et toit plat."""
    a = Asset('house_d')
    plinth(a, 14.0, 9.0)
    with a.at(-2.5, 0, 0):
        w, d, h = 9.0, 9.0, 3.4
        walls(a, w, d, h)
        with on_face(a, w, d, 'front'):
            door(a, 1.8, canopy=True)
            window(a, -2.0, 1.7, w=2.2, h=1.4, shutters=True)
        with on_face(a, w, d, 'back'):
            window(a, -2.4, 1.7, w=1.4)
            window(a, 1.8, 1.7, w=2.4, h=1.6)
        with on_face(a, w, d, 'left'):
            window(a, 0, 1.7, w=1.0)
            window(a, 0, 4.5, w=0.7, h=0.8, bars=False)
        gable_roof(a, w, d, h, 3.0)
        chimney(a, -2.5, 1.5, h + 0.8, 2.8, role='stone')
    with a.at(4.5, 0, 0.5):
        w, d, h = 5.0, 8.0, 3.0
        walls(a, w, d, h)
        a.box(0, h + 0.15, 0, w + 0.3, 0.3, d + 0.3, 'trim')
        with on_face(a, w, d, 'front'):
            a.box(0, 1.15, 0.03, 3.4, 2.3, 0.08, 'steel')
            for y in (0.45, 0.9, 1.35, 1.8):
                a.box(0, y, 0.08, 3.4, 0.05, 0.04, 'metal')
            a.box(0, 2.42, 0.08, 3.7, 0.15, 0.16, 'trim')
            a.box(0, -0.12, 1.6, 3.6, 0.1, 3.2, 'concrete')
        with on_face(a, w, d, 'right'):
            window(a, 0, 1.7, w=1.0, h=0.8, bars=False)
    return a.finish(coll)


def shop(coll, name, terrace=False):
    """Commerce : vitrine, store, bandeau d'enseigne, logements à l'étage."""
    a = Asset(name)
    w, d, h = 12.0, 10.0, 7.0
    plinth(a, w, d)
    walls(a, w, d, h)
    cornice(a, w, d, h + 0.1, t=0.3)
    a.box(0, h + 0.55, 0, w, 0.7, d, 'wall')
    a.box(0, h + 0.95, 0, w + 0.18, 0.1, d + 0.18, 'trim')
    with on_face(a, w, d, 'front'):
        a.box(0, 1.9, 0.04, w - 0.6, 3.8, 0.1, 'dark')  # devanture
        for x in (-3.6, 3.0):
            a.box(x, 1.85, 0.1, 3.8 if x < 0 else 4.4, 2.6, 0.06, 'glassB')
        a.box(-0.5, 1.4, 0.1, 1.4, 2.6, 0.06, 'glass')
        a.box(0, 0.25, 0.12, w - 0.6, 0.5, 0.1, 'stoneDark')
        a.box(0, 3.45, 0.14, w - 0.4, 0.75, 0.14, 'sign')  # bandeau d'enseigne
        # store banne
        a.hexa([(-5.4, 3.0, 0.1), (5.4, 3.0, 0.1), (5.4, 2.45, 2.2), (-5.4, 2.45, 2.2),
                (-5.4, 3.1, 0.1), (5.4, 3.1, 0.1), (5.4, 2.55, 2.2), (-5.4, 2.55, 2.2)], 'awning')
        for i in range(11):
            a.box(-5.4 + 1.08 * i + 0.27, 2.32, 2.2, 0.54, 0.35, 0.05, 'awning' if i % 2 else 'white')
        for x in (-3.6, 0.0, 3.6):
            window(a, x, 5.2, w=1.2, h=1.6, shutters=True)
            a.box(x, 4.3, 0.35, 1.6, 0.25, 0.4, 'darkwood')  # jardinière
            for k in range(4):
                a.ico(x - 0.6 + k * 0.4, 4.55, 0.35, 0.2, 'flowerR' if k % 2 else 'leafLight', sub=0)
        if terrace:
            for x in (-3.0, 2.6):
                with a.at(x, 0, 3.6):
                    a.cyl(0, 0.38, 0, 0.45, 0.06, 'white', segs=10)
                    a.cyl(0, 0.2, 0, 0.05, 0.4, 'metal', segs=6)
                    a.cyl(0, 1.2, 0, 0.04, 2.4, 'metal', segs=6)
                    a.cyl(0, 2.25, 0, 1.4, 0.45, 'awning', segs=8, r2=0.1)
                    for s in (-1, 1):
                        a.box(s * 0.75, 0.25, 0, 0.4, 0.05, 0.4, 'metal')
                        a.box(s * 0.92, 0.5, 0, 0.05, 0.5, 0.4, 'metal')
    with on_face(a, w, d, 'back'):
        door(a, -3.0, w=1.0, glass_top=False)
        for x in (-3.6, 0.0, 3.6):
            window(a, x, 5.2, w=1.2, h=1.5)
    for side in ('left', 'right'):
        with on_face(a, w, d, side):
            window(a, 0, 5.2, w=1.0, h=1.4)
    a.box(-3.0, h + 1.5, -2.5, 1.4, 1.0, 1.1, 'steel')
    return a.finish(coll)


def apartment(coll):
    """Petit immeuble de cinq niveaux, balcons filants, cage d'escalier sur le toit."""
    a = Asset('apartment')
    w, d, fl, n = 16.0, 11.0, 3.1, 5
    h = fl * n
    plinth(a, w, d)
    walls(a, w, d, h)
    a.box(0, fl / 2, 0, w + 0.1, fl, d + 0.1, 'stone')
    cornice(a, w, d, h + 0.1, t=0.35)
    a.box(0, h + 0.55, 0, w, 0.7, d, 'wall')
    with on_face(a, w, d, 'front'):
        door(a, 0, w=1.8, h=2.5)
        a.box(0, 2.95, 0.7, 3.0, 0.15, 1.4, 'concrete')
        for x in (-5.5, -2.8, 2.8, 5.5):
            window(a, x, 1.6, w=1.3, h=1.4)
        for f in range(1, n):
            y = f * fl
            for x in (-5.0, 0.0, 5.0):
                window(a, x, y + 1.3, w=1.6, h=2.0, bars=False)
                a.box(x, y + 0.08, 0.55, 3.6, 0.16, 1.1, 'concrete')
                railing(a, x - 1.8, x + 1.8, y + 0.16, 1.08, h=0.95, role='steel', step=0.45)
            for x in (-2.5, 2.5):
                window(a, x, y + 1.6, w=0.9, h=1.3, bars=False)
    with on_face(a, w, d, 'back'):
        for f in range(n):
            for x in (-6.0, -2.0, 2.0, 6.0):
                window(a, x, f * fl + 1.6, w=1.2, h=1.4, bars=False)
    for side in ('left', 'right'):
        with on_face(a, w, d, side):
            for f in range(n):
                window(a, -2.5, f * fl + 1.6, w=1.0, h=1.3, bars=False)
                window(a, 2.5, f * fl + 1.6, w=1.0, h=1.3, bars=False)
    a.box(-4.0, h + 1.5, -1.5, 3.4, 3.0, 3.4, 'wall')  # cage d'escalier
    a.box(-4.0, h + 3.1, -1.5, 3.7, 0.2, 3.7, 'trim')
    a.cyl(3.5, h + 1.7, -2.0, 1.1, 2.0, 'steel', segs=10)  # réservoir
    a.box(5.5, h + 1.1, 2.5, 1.6, 0.9, 1.0, 'steel')
    return a.finish(coll)


# --- Monuments du village -------------------------------------------------------------------------


def arched_window(a, x, y, w, h, role='glassB'):
    a.box(x, y, 0.03, w, h, 0.07, role)
    a.prism_z([(x - w / 2, y + h / 2), (x + w / 2, y + h / 2), (x, y + h / 2 + w * 0.6)], 0.0, 0.07, role)
    a.box(x, y - h / 2 - 0.08, 0.12, w + 0.3, 0.14, 0.24, 'trim')
    for s in (-1, 1):
        a.box(x + s * (w / 2 + 0.08), y + 0.1, 0.07, 0.16, h + 0.2, 0.16, 'trim')


def church(coll):
    """Église : nef, clocher à flèche avec horloge, abside, contreforts, vitraux en arc."""
    a = Asset('church')
    nw, nz0, nz1, nh = 10.0, -12.0, 8.0, 9.0
    a.box(0, -1.0, -2, nw + 0.4, 2.6, 30, 'stoneDark')
    with a.at(0, 0, (nz0 + nz1) / 2):
        nd = nz1 - nz0
        walls(a, nw, nd, nh, role='stone')
        for s in (-1, 1):
            for z in (-7.5, -2.5, 2.5, 7.5):
                a.hexa([(s * nw / 2, 0, z - 0.4), (s * (nw / 2 + 1.0), 0, z - 0.4),
                        (s * (nw / 2 + 1.0), 0, z + 0.4), (s * nw / 2, 0, z + 0.4),
                        (s * nw / 2, 6.5, z - 0.4), (s * (nw / 2 + 0.25), 6.5, z - 0.4),
                        (s * (nw / 2 + 0.25), 6.5, z + 0.4), (s * nw / 2, 6.5, z + 0.4)], 'stoneDark')
            with on_face(a, nw, nd, 'left' if s < 0 else 'right'):
                for x in (-5.0, 0.0, 5.0):
                    arched_window(a, x, 4.0, 1.2, 3.4)
        gable_roof(a, nw, nd, nh, 5.0, ov=0.4, ovx=0.3, role='roof', gable='stone', ridge='z')
    # abside
    a.cyl(0, nh / 2, nz0, 4.6, nh, 'stone', segs=12)
    a.cyl(0, nh + 1.8, nz0, 5.0, 3.6, 'roof', segs=12, r2=0.3)
    # clocher
    tz = nz1 + 2.6
    with a.at(0, 0, tz):
        tw = 5.4
        a.box(0, 10.0, 0, tw, 20.0, tw, 'stone')
        for y in (7.0, 14.0):
            a.box(0, y, 0, tw + 0.3, 0.3, tw + 0.3, 'trim')
        a.box(0, 20.2, 0, tw + 0.5, 0.4, tw + 0.5, 'trim')
        for side in ('front', 'back', 'left', 'right'):
            with on_face(a, tw, tw, side):
                arched_window(a, 0, 16.6, 1.5, 2.4, role='dark')  # baies du beffroi
                a.cyl(0, 12.2, 0.06, 1.05, 0.14, 'white', segs=16, axis='z')  # horloge
                a.cyl(0, 12.2, 0.0, 1.2, 0.1, 'trim', segs=16, axis='z')
                a.box(0, 12.45, 0.16, 0.09, 0.55, 0.04, 'dark')
                a.box(0.22, 12.2, 0.17, 0.45, 0.08, 0.04, 'dark')
        with on_face(a, tw, tw, 'front'):
            a.box(0, 1.7, 0.03, 2.0, 3.4, 0.1, 'darkwood')
            a.prism_z([(-1.0, 3.4), (1.0, 3.4), (0, 4.4)], 0.0, 0.1, 'darkwood')
            for s in (-1, 1):
                a.box(s * 1.25, 1.9, 0.12, 0.3, 3.8, 0.24, 'trim')
            a.box(0, -0.1, 1.2, 4.0, 0.25, 2.4, 'stone')
            a.box(0, -0.25, 2.0, 4.6, 0.25, 2.6, 'stone')
            arched_window(a, 0, 8.5, 1.4, 2.2)
        a.hull([(-tw / 2 - 0.3, 20.4, -tw / 2 - 0.3), (tw / 2 + 0.3, 20.4, -tw / 2 - 0.3),
                (tw / 2 + 0.3, 20.4, tw / 2 + 0.3), (-tw / 2 - 0.3, 20.4, tw / 2 + 0.3), (0, 31.0, 0)], 'roof')
        a.cyl(0, 31.8, 0, 0.06, 1.8, 'steel', segs=4)
        a.box(0, 32.2, 0, 0.8, 0.07, 0.07, 'steel')
    return a.finish(coll)


def townhall(coll):
    """Mairie : façade symétrique, avant-corps à fronton et horloge, colonnes, perron, drapeau."""
    a = Asset('townhall')
    w, d, h = 22.0, 12.0, 8.6
    plinth(a, w, d, h=0.9)
    walls(a, w, d, h, role='wall')
    a.box(0, 0.9, 0, w + 0.1, 1.8, d + 0.1, 'stone')
    a.box(0, 4.3, 0, w + 0.16, 0.22, d + 0.16, 'trim')
    cornice(a, w, d, h + 0.15, t=0.4, depth=0.35)
    for x in (-w / 2 + 0.25, w / 2 - 0.25):
        for z in (-d / 2 + 0.25, d / 2 - 0.25):
            a.box(x, h / 2, z, 0.6, h, 0.6, 'stone')
    with on_face(a, w, d, 'front'):
        for x in (-9.0, -6.5, 6.5, 9.0):
            window(a, x, 2.6, w=1.2, h=2.0, shutters=False)
            window(a, x, 6.3, w=1.2, h=2.2)
            a.box(x, 7.65, 0.12, 1.7, 0.3, 0.2, 'stone')
        # avant-corps central
        a.box(0, h / 2, 0.6, 7.6, h, 1.2, 'wall')
        a.box(0, 0.9, 0.6, 7.7, 1.8, 1.3, 'stone')
        with a.at(0, 0, 1.2):
            a.box(0, 2.0, 0.03, 2.4, 3.8, 0.1, 'darkwood')
            a.box(0, 3.4, 0.08, 1.8, 0.7, 0.05, 'glass')
            for x in (-2.4, 2.4):
                window(a, x, 6.3, w=1.3, h=2.4)
            window(a, 0, 6.3, w=1.5, h=2.6)
            for x in (-3.3, -1.6, 1.6, 3.3):
                a.cyl(x, h / 2 - 0.1, 0.55, 0.28, h - 0.4, 'trim', segs=10)
                a.box(x, h - 0.4, 0.55, 0.7, 0.3, 0.7, 'trim')
                a.box(x, 0.15, 0.55, 0.7, 0.3, 0.7, 'trim')
            for i in range(4):  # perron
                a.box(0, -0.35 + i * 0.25, 2.3 - i * 0.45, 9.0 - i * 0.6, 0.3, 1.8 - i * 0.4 + 0.9, 'stone')
            # fronton
            a.prism_z([(-4.1, h + 0.35), (4.1, h + 0.35), (0, h + 2.9)], -1.2, 0.25, 'trim')
            a.cyl(0, h + 1.35, 0.3, 0.7, 0.12, 'white', segs=16, axis='z')
            a.box(0, h + 1.55, 0.37, 0.07, 0.42, 0.03, 'dark')
            a.box(0.18, h + 1.35, 0.37, 0.36, 0.07, 0.03, 'dark')
    with on_face(a, w, d, 'back'):
        for x in (-9.0, -6.0, -3.0, 0.0, 3.0, 6.0, 9.0):
            window(a, x, 2.6, w=1.1, h=1.8)
            window(a, x, 6.3, w=1.1, h=2.0)
    for side in ('left', 'right'):
        with on_face(a, w, d, side):
            for x in (-3.0, 3.0):
                window(a, x, 2.6, w=1.1, h=1.8)
                window(a, x, 6.3, w=1.1, h=2.0)
    hip_roof(a, w, d, h + 0.35, 3.6, ov=0.3, role='roof')
    # clocheton et drapeau
    a.box(0, h + 4.6, 0, 1.8, 1.8, 1.8, 'trim')
    a.cone(0, h + 6.3, 0, 1.4, 1.6, 'roof', segs=8)
    a.cyl(0, h + 8.2, 0, 0.05, 3.0, 'steel', segs=6)
    for i, role in enumerate(('blue', 'white', 'red')):
        a.box(0.1 + 0.45 + i * 0.6, h + 9.2, 0, 0.6, 0.85, 0.04, role)
    return a.finish(coll)


def fountain(coll):
    a = Asset('fountain')
    a.cyl(0, 0.1, 0, 4.4, 0.4, 'stone', segs=16)
    a.cyl(0, 0.45, 0, 3.6, 0.7, 'stone', segs=8)
    a.cyl(0, 0.72, 0, 3.2, 0.2, 'water', segs=8)
    a.cyl(0, 1.5, 0, 0.45, 2.4, 'stone', segs=8)
    a.cyl(0, 2.6, 0, 1.4, 0.35, 'stone', segs=8, r2=1.6)
    a.cyl(0, 2.8, 0, 1.25, 0.08, 'water', segs=8)
    a.cyl(0, 3.3, 0, 0.25, 1.0, 'stone', segs=8)
    a.ico(0, 3.9, 0, 0.35, 'stone', sub=1)
    for i in range(8):  # bancs autour
        ang = i * math.pi / 4 + math.pi / 8
        if i % 2:
            continue
        with a.at(math.sin(ang) * 6.5, 0, math.cos(ang) * 6.5, ang):
            bench_geo(a)
    return a.finish(coll)


# --- Garage et station ----------------------------------------------------------------------------


def garage(coll):
    """Atelier du garage (26 x 18 x 9) : bardage nervuré, deux portes sectionnelles, bureau vitré."""
    a = Asset('garage')
    w, d, h = 26.0, 18.0, 9.0
    a.box(0, -1.0, 0, w + 0.3, 2.4, d + 0.3, 'concrete')
    walls(a, w, d, h - 0.4, role='white', y0=-0.4)
    a.box(0, h - 0.1, 0, w + 0.8, 0.6, d + 0.8, 'dark')
    a.box(0, h + 0.5, 0, w + 0.4, 0.6, d + 0.4, 'white')
    for x in range(-12, 13, 2):  # nervures du bardage (côtés et arrière)
        a.box(x, h / 2 - 0.4, -d / 2 - 0.05, 0.16, h - 0.6, 0.1, 'steel')
    for side in (-1, 1):
        for z in range(-8, 9, 2):
            a.box(side * (w / 2 + 0.05), h / 2 - 0.4, z, 0.1, h - 0.6, 0.16, 'steel')
    with on_face(a, w, d, 'front'):
        for sx in (-1, 1):
            x = sx * 5.5
            a.box(x, 2.5, 0.04, 8.0, 5.0, 0.1, 'dark')
            for k in range(10):
                a.box(x, 0.25 + k * 0.5, 0.1, 7.8, 0.06, 0.04, 'metal')
            a.box(x, 2.7, 0.12, 7.0, 0.5, 0.04, 'glass')
            a.box(x, 5.25, 0.14, 8.6, 0.5, 0.2, 'accent')
            for s in (-1, 1):
                a.box(x + s * 4.2, 2.6, 0.14, 0.4, 5.2, 0.2, 'accent')
        a.box(0, 5.6, 0.08, w, 0.5, 0.12, 'accent')
        a.box(0, 7.1, 0.06, 14.4, 2.5, 0.08, 'sign')
        for x in (-11.5, 11.5):
            door(a, x, w=1.0, h=2.2, role='steel')
        for x in (-12.0, -3.0, 3.0, 12.0):
            a.box(x, 6.3, 0.35, 0.5, 0.3, 0.6, 'dark')
            a.box(x, 6.15, 0.55, 0.4, 0.06, 0.4, 'glow')
    with on_face(a, w, d, 'right'):  # bureau vitré
        a.box(3.0, 2.6, 0.05, 7.0, 2.4, 0.1, 'glassB')
        for x in (-0.5, 1.25, 3.0, 4.75, 6.5):
            a.box(x, 2.6, 0.12, 0.12, 2.5, 0.12, 'dark')
        door(a, -3.0, w=1.1, role='steel')
    # pneus et fûts le long du mur ouest
    for i, z in enumerate((-4.0, -2.4, 3.0)):
        for k in range(4):
            a.cyl(-w / 2 - 0.9, 0.15 + k * 0.28, z, 0.42, 0.26, 'dark', segs=10)
    for z in (5.0, 5.9, 6.8):
        a.cyl(-w / 2 - 0.8, 0.45, z, 0.32, 0.9, 'blue' if z < 6 else 'red', segs=10)
    for x in (-8.0, -2.0, 4.0, 10.0):  # puits de lumière
        a.box(x, h + 0.95, -2.0, 2.4, 0.35, 5.0, 'glass')
    a.box(9.0, h + 1.5, 4.0, 2.2, 1.6, 1.6, 'steel')
    return a.finish(coll)


def station_canopy(coll):
    """Auvent de la station (18 x 11 à 5,2 m), piliers, îlots et deux pompes détaillées."""
    a = Asset('station_canopy')
    cw, cd, ch = 18.0, 11.0, 5.2
    a.box(0, ch + 0.1, 0, cw, 0.8, cd, 'white')
    a.box(0, ch - 0.25, 0, cw + 0.1, 0.25, cd + 0.1, 'accent')
    a.box(0, ch + 0.55, 0, cw + 0.2, 0.12, cd + 0.2, 'accent')
    a.box(0, ch - 0.38, 0, cw - 2.0, 0.04, cd - 2.0, 'glow')
    for sx in (-1, 1):
        for sz in (-1, 1):
            px, pz = sx * (cw / 2 - 1.2), sz * (cd / 2 - 1.2)
            a.box(px, ch / 2, pz, 0.5, ch, 0.5, 'steel')
            a.box(px, 0.3, pz, 0.8, 0.6, 0.8, 'concrete')
    for sx in (-1, 1):
        px = sx * 3.0
        a.box(px, 0.12, 0, 2.0, 0.24, 4.6, 'concrete')
        a.box(px, 0.13, 0, 2.1, 0.2, 4.7, 'accent')
        with a.at(px, 0.24, 0):
            a.box(0, 0.85, 0, 0.9, 1.7, 0.6, 'accent')
            a.box(0, 1.45, 0, 0.92, 0.45, 0.62, 'white')
            a.box(0, 1.45, 0.32, 0.6, 0.3, 0.02, 'glow')
            a.box(0, 1.45, -0.32, 0.6, 0.3, 0.02, 'glow')
            for s in (-1, 1):
                a.box(s * 0.5, 0.95, 0, 0.12, 0.5, 0.3, 'dark')
                a.box(s * 0.62, 0.75, 0.0, 0.1, 0.1, 0.1, 'dark')
            a.box(0, 0.2, -1.6, 0.5, 0.4, 0.5, 'yellow')  # protections
            a.box(0, 0.2, 1.6, 0.5, 0.4, 0.5, 'yellow')
    return a.finish(coll)


def station_shop(coll):
    """Boutique de la station (13 x 8), vitrine, toit plat orange, glacière, compresseur."""
    a = Asset('station_shop')
    w, d, h = 13.0, 8.0, 4.2
    plinth(a, w, d, h=0.3, role='concrete')
    walls(a, w, d, h)
    a.box(0, h + 0.25, 0, w + 0.6, 0.5, d + 0.6, 'accent')
    a.box(0, h + 0.55, 0, w + 0.62, 0.1, d + 0.62, 'white')
    with on_face(a, w, d, 'front'):
        a.box(-1.0, 1.4, 0.06, 7.0, 2.4, 0.08, 'glassB')
        for x in (-4.5, -2.75, -1.0, 0.75, 2.5):
            a.box(x, 1.4, 0.12, 0.12, 2.5, 0.12, 'dark')
        a.box(-1.0, 2.68, 0.12, 7.2, 0.15, 0.15, 'dark')
        door(a, 4.2, w=1.4, role='glass', glass_top=False)
        a.box(-5.2, 0.7, 0.6, 1.2, 1.4, 0.8, 'white')  # glacière
        a.box(-5.2, 1.0, 1.01, 1.0, 0.6, 0.02, 'blue')
        a.box(5.8, 0.6, 0.6, 0.6, 1.2, 0.5, 'red')  # gonfleur
    with on_face(a, w, d, 'back'):
        door(a, 3.0, w=1.0, role='steel', glass_top=False)
        window(a, -2.5, 1.8, w=1.0, h=0.8, bars=False)
    a.box(-3.0, h + 1.0, -1.5, 1.8, 0.9, 1.2, 'steel')
    return a.finish(coll)


def totem(coll):
    a = Asset('totem')
    a.box(0, 3.5, 0, 0.6, 7.0, 0.6, 'metal')
    a.box(0, 5.2, 0, 2.0, 3.2, 0.5, 'white')
    for y in (4.2, 4.9, 5.6):
        a.box(0, y, 0.26, 1.6, 0.5, 0.02, 'sign')
        a.box(0, y, -0.26, 1.6, 0.5, 0.02, 'sign')
    a.box(0, 0.25, 0, 1.2, 0.5, 1.0, 'concrete')
    return a.finish(coll)


# --- Campagne, montagne, lac ----------------------------------------------------------------------


def farmhouse(coll):
    """Corps de ferme en pierre à étage, toit de tuiles, appentis en bois."""
    a = Asset('farmhouse')
    w, d, h = 14.0, 9.0, 6.0
    plinth(a, w, d, role='stoneDark')
    walls(a, w, d, h, role='stone')
    with on_face(a, w, d, 'front'):
        door(a, -1.5, w=1.3, canopy=False)
        for x in (-5.0, 2.0, 5.0):
            window(a, x, 1.7, w=1.0, h=1.2, shutters=True, frame='wood', sill='stone')
        for x in (-5.0, -1.5, 2.0, 5.0):
            window(a, x, 4.6, w=0.9, h=1.1, shutters=True, frame='wood', sill='stone')
    with on_face(a, w, d, 'back'):
        for x in (-4.0, 0.0, 4.0):
            window(a, x, 1.7, w=0.9, h=1.0, frame='wood', sill='stone')
            window(a, x, 4.6, w=0.9, h=1.0, frame='wood', sill='stone')
    with on_face(a, w, d, 'left'):
        window(a, 0, 7.0, w=0.6, h=0.7, bars=False, frame='wood')
    gable_roof(a, w, d, h, 3.6, ov=0.5, role='roof', gable='stone')
    chimney(a, -4.5, 1.2, h + 1.0, 3.6, role='stone')
    with a.at(w / 2 + 2.0, 0, 0):  # appentis
        a.box(0, 1.6, 0, 4.0, 3.2, 7.0, 'darkwood')
        for z in range(-3, 4):
            a.box(2.02, 1.6, z, 0.06, 3.2, 0.1, 'wood')
        a.hexa([(-2.3, 3.6, -3.8), (2.4, 2.8, -3.8), (2.4, 2.8, 3.8), (-2.3, 3.6, 3.8),
                (-2.3, 3.8, -3.8), (2.4, 3.0, -3.8), (2.4, 3.0, 3.8), (-2.3, 3.8, 3.8)], 'roof')
        a.box(2.05, 1.2, 0, 0.08, 2.4, 2.6, 'darkwood')
    return a.finish(coll)


def barn(coll):
    """Grange rouge à toit à la Mansart (gambrel), grandes portes à croisillons, lucarne de foin."""
    a = Asset('barn')
    w, d, h = 12.0, 18.0, 5.0  # pignon vers l'avant (+Z)
    plinth(a, w, d, h=0.5, role='concrete')
    walls(a, w, d, h, role='barn')
    prof = [(-w / 2 - 0.5, h - 0.3), (-w / 2 + 1.6, h + 3.4), (0, h + 5.6), (w / 2 - 1.6, h + 3.4), (w / 2 + 0.5, h - 0.3)]
    inner = [(-w / 2, h), (-w / 2 + 1.75, h + 3.2), (0, h + 5.3), (w / 2 - 1.75, h + 3.2), (w / 2, h)]
    with a.at(0, 0, 0, math.pi / 2):
        a.prism_x([(z, y) for z, y in inner], -d / 2, d / 2, 'barn')
    for i in range(len(prof) - 1):
        (x0, y0), (x1, y1) = prof[i], prof[i + 1]
        nx, ny = -(y1 - y0), (x1 - x0)
        l = math.hypot(nx, ny)
        nx, ny = nx / l * 0.22, ny / l * 0.22
        a.hexa([(x0, y0, -d / 2 - 0.4), (x1, y1, -d / 2 - 0.4), (x1, y1, d / 2 + 0.4), (x0, y0, d / 2 + 0.4),
                (x0 + nx, y0 + ny, -d / 2 - 0.4), (x1 + nx, y1 + ny, -d / 2 - 0.4),
                (x1 + nx, y1 + ny, d / 2 + 0.4), (x0 + nx, y0 + ny, d / 2 + 0.4)], 'metal')
    for side in ('front', 'back'):
        with on_face(a, w, d, side):
            a.box(0, 2.3, 0.05, 5.0, 4.6, 0.1, 'barn')
            for s in (-1, 1):
                a.box(s * 1.25, 2.3, 0.12, 2.4, 4.4, 0.04, 'barn')
                a.box(s * 1.25, 2.3, 0.15, 0.15, 4.6, 0.06, 'white')
                a.box(s * 2.55, 2.3, 0.15, 0.15, 4.6, 0.06, 'white')
                a.box(s * 1.25, 2.3, 0.16, 0.15, 5.2, 0.05, 'white', ry=0.0)
            a.box(0, 4.65, 0.15, 5.2, 0.15, 0.06, 'white')
            a.box(0, 0.05, 0.15, 5.2, 0.15, 0.06, 'white')
            for s in (-1, 1):  # croisillons
                a.box(s * 1.25, 2.3, 0.18, 0.14, 4.9, 0.05, 'white', ry=0.0)
            a.box(0, 7.4, 0.06, 2.0, 1.8, 0.1, 'darkwood')
            a.box(0, 7.4, 0.1, 2.3, 2.1, 0.05, 'white')
            a.box(0, 9.6, 0.6, 0.25, 0.25, 1.4, 'darkwood')  # poulie
    for side in ('left', 'right'):
        with on_face(a, w, d, side):
            for x in (-6.0, -2.0, 2.0, 6.0):
                window(a, x, 2.8, w=0.9, h=0.9, frame='white', sill='white', bars=False)
    a.box(0, h + 6.0, 0, 1.0, 1.0, 1.0, 'white')  # cupola
    a.hull([(-0.7, h + 6.5, -0.7), (0.7, h + 6.5, -0.7), (0.7, h + 6.5, 0.7), (-0.7, h + 6.5, 0.7), (0, h + 7.4, 0)], 'metal')
    a.cyl(0, h + 7.8, 0, 0.03, 0.8, 'dark', segs=4)
    return a.finish(coll)


def silo(coll):
    a = Asset('silo')
    a.cyl(0, 0.2, 0, 3.4, 0.8, 'concrete', segs=16)
    a.cyl(0, 7.0, 0, 3.0, 13.0, 'steel', segs=16)
    for y in range(1, 13, 2):
        a.cyl(0, y + 0.5, 0, 3.05, 0.12, 'metal', segs=16)
    a.cyl(0, 14.2, 0, 3.05, 1.6, 'steel', segs=16, r2=0.6)
    a.cyl(0, 15.2, 0, 0.6, 0.4, 'metal', segs=8)
    for k in range(18):  # échelle
        a.box(0, 0.8 + k * 0.75, 3.12, 0.6, 0.05, 0.05, 'dark')
    for s in (-1, 1):
        a.box(s * 0.3, 7.2, 3.12, 0.06, 13.4, 0.06, 'dark')
    return a.finish(coll)


def water_tower(coll):
    a = Asset('water_tower')
    for sx in (-1, 1):
        for sz in (-1, 1):
            a.hexa([(sx * 3.2 - 0.2, 0, sz * 3.2 - 0.2), (sx * 3.2 + 0.2, 0, sz * 3.2 - 0.2),
                    (sx * 3.2 + 0.2, 0, sz * 3.2 + 0.2), (sx * 3.2 - 0.2, 0, sz * 3.2 + 0.2),
                    (sx * 2.0 - 0.18, 12, sz * 2.0 - 0.18), (sx * 2.0 + 0.18, 12, sz * 2.0 - 0.18),
                    (sx * 2.0 + 0.18, 12, sz * 2.0 + 0.18), (sx * 2.0 - 0.18, 12, sz * 2.0 + 0.18)], 'metal')
    for y in (4.0, 8.0):
        k = 3.2 - (y / 12) * 1.2
        for s in (-1, 1):
            a.box(0, y, s * k, 2 * k, 0.15, 0.15, 'metal')
            a.box(s * k, y, 0, 0.15, 0.15, 2 * k, 'metal')
    a.cyl(0, 12.2, 0, 4.0, 0.4, 'metal', segs=14)
    a.cyl(0, 14.6, 0, 3.8, 4.4, 'white', segs=14)
    a.cyl(0, 14.6, 0, 3.85, 0.6, 'accent', segs=14)
    a.cone(0, 17.6, 0, 4.1, 1.8, 'metal', segs=14)
    railing_ring(a, 12.4, 4.3)
    return a.finish(coll)


def railing_ring(a, y, r, n=16):
    for i in range(n):
        ang = i / n * math.tau
        a.box(math.sin(ang) * r, y + 0.5, math.cos(ang) * r, 0.05, 1.0, 0.05, 'metal')
    a.cyl(0, y + 1.0, 0, r, 0.06, 'metal', segs=n)


def chalet(coll):
    """Chalet de montagne : soubassement en pierre, étage en bois, balcon, grand débord de toit."""
    a = Asset('chalet')
    w, d = 11.0, 10.0
    plinth(a, w, d, h=0.4, role='stoneDark')
    a.box(0, 1.5, 0, w, 3.0, d, 'stone')
    a.box(0, 4.4, 0, w, 2.8, d, 'wood')
    for y in [3.2 + 0.35 * k for k in range(8)]:
        for side in (-1, 1):
            a.box(side * (w / 2 + 0.03), y, 0, 0.06, 0.06, d, 'darkwood')
    with on_face(a, w, d, 'front'):
        door(a, -2.5, w=1.2, role='darkwood', glass_top=False, step=True)
        for x in (0.5, 3.3):
            window(a, x, 1.6, w=1.1, h=1.1, shutters=True, frame='darkwood', sill='stone')
        for x in (-3.0, 0.0, 3.0):
            window(a, x, 4.4, w=1.0, h=1.4, frame='darkwood', sill='darkwood', bars=False)
        a.box(0, 3.1, 0.75, w + 0.4, 0.2, 1.5, 'darkwood')  # balcon
        for i in range(23):
            a.box(-w / 2 + 0.1 + i * (w - 0.2) / 22, 3.65, 1.45, 0.25, 0.9, 0.06, 'wood')
        a.box(0, 4.15, 1.45, w + 0.4, 0.1, 0.14, 'darkwood')
        for s in (-1, 1):
            a.box(s * (w / 2 - 0.2), 2.2, 1.3, 0.2, 1.8, 0.2, 'darkwood')
        window(a, 0, 7.0, w=1.0, h=0.9, frame='darkwood', bars=False)
    with on_face(a, w, d, 'back'):
        for x in (-2.5, 2.5):
            window(a, x, 1.6, w=1.0, h=1.0, frame='darkwood', sill='stone')
            window(a, x, 4.4, w=1.0, h=1.2, frame='darkwood', sill='darkwood')
    for side in ('left', 'right'):
        with on_face(a, w, d, side):
            window(a, -2.0, 4.4, w=1.0, h=1.2, shutters=True, frame='darkwood', sill='darkwood')
            window(a, 2.0, 4.4, w=1.0, h=1.2, shutters=True, frame='darkwood', sill='darkwood')
    gable_roof(a, w, d, 5.8, 3.4, ov=1.4, ovx=1.2, thick=0.3, role='roof', gable='wood', ridge='z')
    chimney(a, 2.5, -2.0, 7.6, 2.4, role='stone')
    with a.at(-w / 2 - 0.6, 0, -1.0):  # tas de bois
        for k in range(3):
            for j in range(6):
                a.cyl(0, 0.2 + k * 0.36, -1.5 + j * 0.6, 0.17, 1.0, 'wood', segs=6, axis='x')
    return a.finish(coll)


def lakehouse(coll):
    """Maison au bord du lac : bardage clair, terrasse en bois, grandes baies."""
    a = Asset('lakehouse')
    w, d, h = 10.0, 8.0, 3.4
    for x in (-4.5, -1.5, 1.5, 4.5):
        for z in (-3.5, 0.0, 3.5, 6.2):
            a.box(x, -0.6, z, 0.3, 2.4, 0.3, 'darkwood')
    a.box(0, 0.45, 1.2, w + 0.4, 0.2, d + 2.8, 'wood')
    a.box(0, 0.55 + h / 2, 0, w, h, d, 'white')
    for y in [0.9 + 0.3 * k for k in range(10)]:
        a.box(0, y, d / 2 + 0.02, w, 0.04, 0.05, 'trim')
    with a.at(0, 0.55, 0):
        with on_face(a, w, d, 'front'):
            a.box(-1.5, 1.4, 0.05, 5.0, 2.3, 0.08, 'glassB')
            for x in (-4.0, -2.75, -1.5, -0.25, 1.0):
                a.box(x, 1.4, 0.11, 0.1, 2.4, 0.1, 'darkwood')
            door(a, 3.0, w=1.0, role='darkwood', step=False)
        with on_face(a, w, d, 'back'):
            window(a, -2.5, 1.7, w=1.1, h=1.0, frame='darkwood')
            window(a, 2.5, 1.7, w=1.1, h=1.0, frame='darkwood')
        for side in ('left', 'right'):
            with on_face(a, w, d, side):
                window(a, 0, 1.7, w=1.4, h=1.1, frame='darkwood')
        gable_roof(a, w, d, h, 2.6, ov=0.9, ovx=0.5, role='roof', gable='white')
    railing(a, -w / 2 - 0.1, w / 2 + 0.1, 0.55, d / 2 + 2.5, h=0.9, role='wood', step=0.6)
    for k in range(3):
        a.box(-3.6, 0.35 - k * 0.22, d / 2 + 2.95 + k * 0.4, 1.4, 0.15, 0.4, 'wood')
    return a.finish(coll)


def pier(coll):
    """Ponton en bois de 24 m (de z = 0 au bord à z = -24 sur l'eau), sur pieux, avec bittes."""
    a = Asset('pier')
    L, W = 24.0, 3.2
    a.box(0, 0.0, -L / 2, W, 0.25, L, 'wood')
    for k in range(int(L / 0.5)):
        a.box(0, 0.135, -0.25 - k * 0.5, W, 0.03, 0.04, 'darkwood')
    for z in range(0, int(L) + 1, 3):
        for s in (-1, 1):
            a.cyl(s * (W / 2 - 0.1), -2.0, -z, 0.14, 4.4, 'darkwood', segs=6)
    for z in (6, 12, 18, 23):
        for s in (-1, 1):
            a.cyl(s * (W / 2 - 0.3), 0.35, -z, 0.12, 0.45, 'dark', segs=8)
    for z in (4.0, 14.0):
        a.box(1.0, 0.45, -z, 0.4, 0.06, 1.6, 'wood')
    return a.finish(coll)


def boathouse(coll):
    a = Asset('boathouse')
    w, d, h = 7.0, 11.0, 3.6
    for x in (-3.3, 3.3):
        for z in (-5.0, -1.5, 2.0, 5.0):
            a.cyl(x, -1.2, z, 0.16, 3.6, 'darkwood', segs=6)
    a.box(-2.6, 0.3, 0, 1.8, 0.2, d, 'wood')
    a.box(2.6, 0.3, 0, 1.8, 0.2, d, 'wood')
    for s in (-1, 1):
        a.box(s * w / 2, 0.4 + h / 2, 0, 0.2, h, d, 'darkwood')
        for z in range(-5, 6):
            a.box(s * (w / 2 + 0.11), 0.4 + h / 2, z, 0.05, h, 0.1, 'wood')
    a.box(0, 0.4 + h / 2, -d / 2, w, h, 0.2, 'darkwood')
    with a.at(0, 0.4, 0):
        gable_roof(a, w, d, h, 2.4, ov=0.6, ovx=0.4, role='roof', gable='darkwood', ridge='z')
    a.box(0, 0.4 + h - 0.3, d / 2, w, 0.6, 0.2, 'darkwood')
    a.hull([(-1.2, 0.1, -3.8), (1.2, 0.1, -3.8), (1.2, 0.1, 3.0), (-1.2, 0.1, 3.0), (0, 0.1, 4.6),
            (-0.8, -0.4, -3.6), (0.8, -0.4, -3.6), (0, -0.5, 3.8)], 'white')  # barque
    a.box(0, 0.25, 0, 2.2, 0.08, 0.3, 'wood')
    return a.finish(coll)


def lighthouse(coll):
    a = Asset('lighthouse')
    a.cyl(0, 0.0, 0, 4.0, 1.6, 'stoneDark', segs=12)
    bands = 6
    for k in range(bands):
        y0, y1 = 0.8 + k * 2.6, 0.8 + (k + 1) * 2.6
        r0, r1 = 3.0 - k * 0.15, 3.0 - (k + 1) * 0.15
        a.cyl(0, (y0 + y1) / 2, 0, r0, y1 - y0, 'white' if k % 2 == 0 else 'red', segs=14, r2=r1)
    top = 0.8 + bands * 2.6
    a.cyl(0, top + 0.15, 0, 3.0, 0.3, 'dark', segs=14)
    railing_ring(a, top + 0.3, 2.85)
    a.cyl(0, top + 1.3, 0, 1.4, 2.0, 'glow', segs=10)
    for i in range(6):
        ang = i / 6 * math.tau
        a.box(math.sin(ang) * 1.42, top + 1.3, math.cos(ang) * 1.42, 0.08, 2.0, 0.08, 'dark', ry=ang)
    a.cyl(0, top + 2.5, 0, 1.6, 0.4, 'red', segs=10)
    a.cone(0, top + 3.3, 0, 1.4, 1.2, 'red', segs=10)
    a.cyl(0, top + 4.1, 0, 0.05, 0.8, 'dark', segs=4)
    for k in range(4):  # fenêtres
        with a.at(0, 0, 0, k * math.pi / 2 + 0.4):
            a.box(0, 4.5 + k * 3.0, 2.85 - k * 0.15, 0.6, 0.9, 0.2, 'glass')
    with a.at(0, 0, 0):
        a.box(0, 1.1, 3.1, 1.0, 2.0, 0.3, 'door')
    return a.finish(coll)


def turbine(coll):
    """Éolienne : mât conique de 42 m et nacelle (le rotor est un modèle à part qui tourne)."""
    a = Asset('turbine')
    a.cyl(0, 0.0, 0, 3.0, 1.0, 'concrete', segs=12)
    a.cyl(0, 21.0, 0, 1.5, 42.0, 'white', segs=12, r2=0.85)
    a.cyl(0, 3.0, 0, 1.47, 0.4, 'accent', segs=12)
    with a.at(0, 42.8, 0):
        a.hull([(-1.1, -0.9, -2.2), (1.1, -0.9, -2.2), (1.1, -0.9, 3.4), (-1.1, -0.9, 3.4),
                (-1.0, 1.0, -2.0), (1.0, 1.0, -2.0), (1.0, 1.0, 3.0), (-1.0, 1.0, 3.0)], 'white')
        a.box(0, 1.05, -1.2, 0.6, 0.12, 0.6, 'dark')
    return a.finish(coll)


def rotor(coll):
    """Rotor de l'éolienne : moyeu et trois pales, origine au moyeu, axe de rotation = Z."""
    a = Asset('rotor')
    a.cyl(0, 0, 0.4, 1.0, 1.6, 'white', segs=10, r2=0.4, axis='z')
    a.ico(0, 0, 1.3, 0.5, 'white', sub=1)
    for i in range(3):
        ang = i * math.tau / 3
        c, s = math.cos(ang), math.sin(ang)

        def P(x, y, z):
            return (x * c - y * s, x * s + y * c, z)

        L = 21.0
        a.hexa([P(-0.7, 0.8, -0.12), P(0.7, 0.8, -0.12), P(0.15, L, -0.05), P(-0.25, L, -0.05),
                P(-0.7, 0.8, 0.22), P(0.7, 0.8, 0.22), P(0.15, L, 0.05), P(-0.25, L, 0.05)], 'white')
        a.hexa([P(-0.3, L * 0.85, -0.07), P(0.2, L * 0.85, -0.07), P(0.15, L, -0.06), P(-0.25, L, -0.06),
                P(-0.3, L * 0.85, 0.08), P(0.2, L * 0.85, 0.08), P(0.15, L, 0.07), P(-0.25, L, 0.07)], 'accent')
    return a.finish(coll)


# --- Zone industrielle ----------------------------------------------------------------------------


def warehouse(coll):
    """Entrepôt 32 x 20 : bardage nervuré, trois portes sectionnelles, quais, sheds vitrés."""
    a = Asset('warehouse')
    w, d, h = 32.0, 20.0, 8.0
    a.box(0, -1.2, 0, w + 0.4, 2.6, d + 0.4, 'concrete')
    walls(a, w, d, h, role='wall')
    for x in range(-15, 16, 1):
        a.box(x, h / 2, d / 2 + 0.05, 0.12, h, 0.1, 'steel')
        a.box(x, h / 2, -d / 2 - 0.05, 0.12, h, 0.1, 'steel')
    for z in range(-9, 10, 1):
        for s in (-1, 1):
            a.box(s * (w / 2 + 0.05), h / 2, z, 0.1, h, 0.12, 'steel')
    a.box(0, 1.0, 0, w + 0.12, 2.0, d + 0.12, 'concrete')
    gable_roof(a, w, d, h, 2.4, ov=0.5, ovx=0.4, thick=0.2, role='metal', gable='wall')
    for x in (-10.0, 0.0, 10.0):
        a.box(x, h + 1.9, 2.0, 6.0, 0.25, 2.0, 'glass')
    with on_face(a, w, d, 'front'):
        for x in (-10.0, 0.0, 10.0):
            a.box(x, 2.6, 0.12, 5.0, 4.6, 0.1, 'steel')
            for k in range(9):
                a.box(x, 0.4 + k * 0.5, 0.18, 4.9, 0.05, 0.04, 'metal')
            a.box(x, 5.1, 0.2, 5.6, 0.4, 0.2, 'accent')
            a.box(x, 0.6, 1.2, 5.6, 1.2, 2.4, 'concrete')  # quai
            a.box(x - 2.9, 0.6, 2.45, 0.3, 1.0, 0.1, 'dark')
            a.box(x + 2.9, 0.6, 2.45, 0.3, 1.0, 0.1, 'dark')
            a.box(x, 5.7, 0.45, 0.6, 0.3, 0.6, 'dark')
            a.box(x, 5.55, 0.65, 0.4, 0.05, 0.4, 'glow')
        a.box(-15.0 + 1.8, 6.6, 0.14, 3.0, 1.0, 0.1, 'glass')
        door(a, 15.0 - 2.0, w=1.1, role='steel', glass_top=False)
    return a.finish(coll)


def container(coll):
    a = Asset('container')
    L, W, H = 6.1, 2.44, 2.6
    a.box(0, H / 2, 0, L, H, W, 'wall')
    for i in range(13):
        x = -L / 2 + 0.25 + i * (L - 0.5) / 12
        for s in (-1, 1):
            a.box(x, H / 2, s * (W / 2 + 0.03), 0.18, H - 0.3, 0.06, 'wall')
    for s in (-1, 1):
        a.box(0, H - 0.08, s * (W / 2), L + 0.02, 0.16, 0.12, 'dark')
        a.box(0, 0.08, s * (W / 2), L + 0.02, 0.16, 0.12, 'dark')
    a.box(L / 2 + 0.02, H / 2, 0, 0.06, H, W, 'wall')
    for z in (-0.6, -0.3, 0.3, 0.6):
        a.box(L / 2 + 0.07, H / 2, z, 0.05, H - 0.3, 0.04, 'steel')
    a.box(L / 2 + 0.06, H / 2, 0, 0.04, H - 0.2, 0.04, 'dark')
    return a.finish(coll)


def tank(coll):
    a = Asset('tank')
    a.cyl(0, 2.0, 0, 1.6, 9.0, 'white', segs=14, axis='x')
    for s in (-1, 1):
        a.ico(s * 4.5, 2.0, 0, 1.6, 'white', sub=1, scale=(0.35, 1, 1))
        a.box(s * 3.0, 0.5, 0, 0.5, 1.0, 2.8, 'concrete')
    for x in (-2.0, 0.0, 2.0):
        a.cyl(x, 2.0, 0, 1.63, 0.2, 'accent', segs=14, axis='x')
    a.box(0, 3.7, 0, 1.2, 0.2, 1.2, 'metal')
    railing(a, -0.6, 0.6, 3.8, 0.6, h=0.8, role='metal', step=0.3)
    return a.finish(coll)


# --- Mobilier et petits éléments (instanciés par le jeu) ------------------------------------------


def lamp(coll):
    a = Asset('lamp')
    a.cyl(0, 0.3, 0, 0.22, 0.6, 'dark', segs=8, r2=0.14)
    a.cyl(0, 3.0, 0, 0.1, 5.0, 'dark', segs=8, r2=0.07)
    for k in range(4):  # crosse
        t0, t1 = k / 4, (k + 1) / 4
        x0, y0 = math.sin(t0 * math.pi / 2) * 1.1, 5.4 + math.sin(t0 * math.pi) * 0.2
        x1, y1 = math.sin(t1 * math.pi / 2) * 1.1, 5.4 + math.sin(t1 * math.pi) * 0.2
        a.box((x0 + x1) / 2, (y0 + y1) / 2 + (0.0 if k else -0.1), 0, abs(x1 - x0) + 0.1, 0.1 + abs(y1 - y0), 0.1, 'dark')
    a.box(1.15, 5.38, 0, 0.7, 0.2, 0.42, 'dark')
    a.box(1.15, 5.24, 0, 0.56, 0.08, 0.32, 'glow')
    return a.finish(coll)


def bench_geo(a):
    for k in range(3):
        a.box(0, 0.45, -0.18 + k * 0.16, 1.8, 0.05, 0.13, 'wood')
    for k in range(2):
        a.box(0, 0.7 + k * 0.18, -0.3, 1.8, 0.12, 0.05, 'wood')
    for s in (-1, 1):
        a.box(s * 0.75, 0.22, 0, 0.06, 0.44, 0.5, 'dark')
        a.box(s * 0.75, 0.62, -0.3, 0.06, 0.6, 0.06, 'dark')


def bench(coll):
    a = Asset('bench')
    bench_geo(a)
    return a.finish(coll)


def bin_(coll):
    a = Asset('bin')
    a.cyl(0, 0.5, 0, 0.28, 0.9, 'accent', segs=10, r2=0.3)
    a.cyl(0, 0.98, 0, 0.32, 0.06, 'dark', segs=10)
    a.cyl(0, 0.03, 0, 0.3, 0.06, 'dark', segs=10)
    return a.finish(coll)


def hydrant(coll):
    a = Asset('hydrant')
    a.cyl(0, 0.4, 0, 0.13, 0.8, 'red', segs=8)
    a.ico(0, 0.82, 0, 0.14, 'red', sub=1)
    a.cyl(0, 0.55, 0, 0.06, 0.42, 'red', segs=6, axis='x')
    a.cyl(0, 0.05, 0, 0.2, 0.1, 'red', segs=8)
    return a.finish(coll)


def mailbox(coll):
    a = Asset('mailbox')
    a.box(0, 0.5, 0, 0.08, 1.0, 0.08, 'dark')
    a.box(0, 1.15, 0, 0.45, 0.5, 0.35, 'yellow')
    a.cyl(0, 1.4, 0, 0.225, 0.35, 'yellow', segs=8, axis='z')
    a.box(0, 1.2, 0.18, 0.3, 0.04, 0.02, 'dark')
    return a.finish(coll)


def bus_stop(coll):
    a = Asset('bus_stop')
    a.box(0, 0.06, 0, 4.4, 0.12, 2.0, 'concrete')
    for x in (-2.0, 2.0):
        a.box(x, 1.3, -0.7, 0.1, 2.5, 0.1, 'dark')
        a.box(x, 1.3, 0.7, 0.1, 2.5, 0.1, 'dark')
    a.box(0, 2.6, 0, 4.6, 0.12, 1.9, 'dark')
    a.box(0, 1.35, -0.72, 4.0, 2.2, 0.04, 'glassB')
    a.box(-2.0, 1.35, 0, 0.04, 2.2, 1.3, 'glassB')
    a.box(0.3, 1.5, -0.66, 1.2, 1.7, 0.06, 'accent')
    with a.at(0.5, 0, -0.3):
        bench_geo(a)
    a.box(2.4, 1.4, 0.8, 0.07, 2.8, 0.07, 'dark')
    a.box(2.4, 2.8, 0.8, 0.6, 0.6, 0.04, 'blue')
    return a.finish(coll)


def fence(coll):
    """Clôture en bois de 4 m (de x = -2 à x = 2)."""
    a = Asset('fence')
    for x in (-2.0, 2.0):
        a.box(x, 0.55, 0, 0.14, 1.1, 0.14, 'darkwood')
    for y in (0.35, 0.8):
        a.box(0, y, 0, 4.0, 0.1, 0.05, 'wood')
    for i in range(10):
        x = -1.8 + i * 0.4
        a.prism_z([(x - 0.07, 0.1), (x + 0.07, 0.1), (x + 0.07, 0.95), (x, 1.05), (x - 0.07, 0.95)], 0.03, 0.06, 'white')
    return a.finish(coll)


def rail_fence(coll):
    """Clôture de pré (3 lisses), 4 m."""
    a = Asset('rail_fence')
    for x in (-2.0, 2.0):
        a.box(x, 0.6, 0, 0.16, 1.25, 0.16, 'wood')
    for y in (0.35, 0.7, 1.05):
        a.box(0, y, 0, 4.1, 0.1, 0.07, 'wood')
    return a.finish(coll)


def hedge(coll):
    a = Asset('hedge')
    a.box(0, 0.6, 0, 4.0, 1.2, 1.0, 'leafDark')
    for i in range(5):
        a.ico(-1.6 + i * 0.8, 1.15, 0, 0.5, 'leaf', sub=0, scale=(1, 0.6, 1))
    return a.finish(coll)


def stone_wall(coll):
    a = Asset('stone_wall')
    rnd = random.Random(4)
    a.box(0, 0.45, 0, 4.0, 0.9, 0.6, 'stoneDark')
    for row in range(3):
        x = -2.0 + (0.3 if row % 2 else 0)
        while x < 2.0:
            l = 0.5 + rnd.random() * 0.4
            l = min(l, 2.0 - x)
            a.box(x + l / 2, 0.15 + row * 0.3, 0.02, l - 0.04, 0.26, 0.66, 'stone')
            x += l
    a.box(0, 0.95, 0, 4.0, 0.12, 0.7, 'stone')
    return a.finish(coll)


def power_pole(coll):
    a = Asset('power_pole')
    a.cyl(0, 4.6, 0, 0.16, 9.2, 'darkwood', segs=6, r2=0.12)
    a.box(0, 8.4, 0, 2.6, 0.14, 0.14, 'darkwood')
    for x in (-1.1, 0.0, 1.1):
        a.cyl(x, 8.6, 0, 0.06, 0.25, 'white', segs=6)
    a.hexa([(-0.05, 7.6, -0.04), (0.05, 7.6, -0.04), (0.05, 7.6, 0.04), (-0.05, 7.6, 0.04),
            (-0.85, 8.35, -0.04), (-0.75, 8.35, -0.04), (-0.75, 8.35, 0.04), (-0.85, 8.35, 0.04)], 'darkwood')
    return a.finish(coll)


def pylon(coll):
    """Pylône électrique en treillis (27 m), trois bras."""
    a = Asset('pylon')
    H = 27.0
    for sx in (-1, 1):
        for sz in (-1, 1):
            a.hexa([(sx * 3.0 - 0.15, 0, sz * 3.0 - 0.15), (sx * 3.0 + 0.15, 0, sz * 3.0 - 0.15),
                    (sx * 3.0 + 0.15, 0, sz * 3.0 + 0.15), (sx * 3.0 - 0.15, 0, sz * 3.0 + 0.15),
                    (sx * 0.8 - 0.1, H, sz * 0.8 - 0.1), (sx * 0.8 + 0.1, H, sz * 0.8 - 0.1),
                    (sx * 0.8 + 0.1, H, sz * 0.8 + 0.1), (sx * 0.8 - 0.1, H, sz * 0.8 + 0.1)], 'steel')
    for y in range(3, 27, 3):
        k = 3.0 - (y / H) * 2.2
        for s in (-1, 1):
            a.box(0, y, s * k, 2 * k, 0.1, 0.1, 'steel')
            a.box(s * k, y, 0, 0.1, 0.1, 2 * k, 'steel')
            a.box(0, y + 1.5, s * k, 2 * k * 1.1, 0.08, 0.08, 'steel', ry=0.0)
    for y, L in ((18.0, 6.0), (22.0, 5.0), (26.0, 3.5)):
        a.hexa([(-L, y, -0.15), (L, y, -0.15), (L, y, 0.15), (-L, y, 0.15),
                (-L * 0.3, y + 1.2, -0.15), (L * 0.3, y + 1.2, -0.15), (L * 0.3, y + 1.2, 0.15), (-L * 0.3, y + 1.2, 0.15)], 'steel')
        for s in (-1, 1):
            a.cyl(s * (L - 0.2), y - 0.7, 0, 0.12, 1.4, 'glass', segs=6)
    a.cone(0, H + 1.2, 0, 1.1, 2.4, 'steel', segs=4)
    return a.finish(coll)


def billboard(coll):
    """Panneau d'affichage 8 x 4 m sur deux poteaux (le visuel est appliqué par le jeu)."""
    a = Asset('billboard')
    for x in (-2.5, 2.5):
        a.box(x, 3.0, -0.2, 0.3, 6.0, 0.3, 'metal')
    a.box(0, 5.5, 0, 8.4, 4.4, 0.3, 'dark')
    a.box(0, 3.25, 0.5, 8.4, 0.08, 0.9, 'metal')
    for x in (-3.0, 0.0, 3.0):
        a.box(x, 7.85, 0.5, 0.12, 0.12, 0.9, 'dark')
        a.box(x, 7.75, 0.9, 0.4, 0.12, 0.2, 'glow')
    return a.finish(coll)


def picnic(coll):
    a = Asset('picnic')
    a.box(0, 0.75, 0, 2.0, 0.07, 0.8, 'wood')
    for s in (-1, 1):
        a.box(0, 0.45, s * 0.7, 2.0, 0.06, 0.3, 'wood')
        for x in (-0.8, 0.8):
            a.hexa([(x - 0.04, 0, s * 0.95), (x + 0.04, 0, s * 0.95), (x + 0.04, 0, s * 0.85), (x - 0.04, 0, s * 0.85),
                    (x - 0.04, 0.75, s * 0.1), (x + 0.04, 0.75, s * 0.1), (x + 0.04, 0.75, s * 0.0), (x - 0.04, 0.75, s * 0.0)], 'darkwood')
    return a.finish(coll)


def tires(coll):
    a = Asset('tires')
    for k in range(5):
        a.cyl(0, 0.14 + k * 0.27, 0, 0.42, 0.25, 'dark', segs=10)
        a.cyl(0, 0.14 + k * 0.27, 0, 0.22, 0.26, 'asphalt', segs=8)
    return a.finish(coll)


def barrels(coll):
    a = Asset('barrels')
    for (x, z, role) in ((0, 0, 'blue'), (0.7, 0.1, 'red'), (0.3, 0.65, 'blue')):
        a.cyl(x, 0.45, z, 0.3, 0.9, role, segs=10)
        a.cyl(x, 0.3, z, 0.31, 0.04, 'dark', segs=10)
        a.cyl(x, 0.62, z, 0.31, 0.04, 'dark', segs=10)
    return a.finish(coll)


def barrier(coll):
    """Séparateur en béton (type GBA) de 4 m, rayé."""
    a = Asset('barrier')
    a.prism_x([(-0.3, 0.0), (0.3, 0.0), (0.3, 0.1), (0.1, 0.3), (0.08, 0.8), (-0.08, 0.8), (-0.1, 0.3), (-0.3, 0.1)], -2.0, 2.0, 'concrete')
    for x in (-1.5, -0.5, 0.5, 1.5):
        a.box(x, 0.55, 0, 0.5, 0.3, 0.22, 'accent')
    return a.finish(coll)


def grandstand(coll):
    """Tribune de 20 m à 6 gradins, toit sur poteaux, rampe d'accès."""
    a = Asset('grandstand')
    W = 20.0
    for k in range(6):
        a.box(0, 0.25 + k * 0.45, -k * 0.85, W, 0.5 + k * 0.9, 0.85, 'concrete')
        for x in range(-9, 10):
            a.box(x, 0.55 + k * 0.45 + k * 0.45, -k * 0.85 + 0.1, 0.42, 0.12, 0.42, 'accent' if (x + k) % 3 else 'white')
    a.box(0, 2.6, -5.0, W, 5.2, 0.3, 'concrete')
    for x in (-9.6, -3.2, 3.2, 9.6):
        a.box(x, 3.6, -5.0, 0.3, 7.2, 0.3, 'steel')
        a.box(x, 6.0, -2.5, 0.2, 0.2, 5.2, 'steel')
    a.hexa([(-W / 2 - 0.4, 7.2, -5.4), (W / 2 + 0.4, 7.2, -5.4), (W / 2 + 0.4, 6.4, 1.0), (-W / 2 - 0.4, 6.4, 1.0),
            (-W / 2 - 0.4, 7.45, -5.4), (W / 2 + 0.4, 7.45, -5.4), (W / 2 + 0.4, 6.65, 1.0), (-W / 2 - 0.4, 6.65, 1.0)], 'white')
    a.box(0, 6.55, 1.0, W + 0.8, 0.4, 0.1, 'accent')
    railing(a, -W / 2, W / 2, 0.5, 0.4, h=1.0, role='steel', step=1.0)
    return a.finish(coll)


def tower(coll):
    """Tour de contrôle de la plaine de sable : fût, cabine vitrée, toit, antenne."""
    a = Asset('tower')
    a.box(0, 5.0, 0, 3.2, 10.0, 3.2, 'concrete')
    for y in (3.0, 6.0):
        with on_face(a, 3.2, 3.2, 'front'):
            window(a, 0, y, w=0.8, h=1.0, bars=False)
    with on_face(a, 3.2, 3.2, 'front'):
        door(a, 0, w=1.0, role='steel', glass_top=False)
    a.box(0, 10.2, 0, 6.0, 0.4, 6.0, 'concrete')
    a.box(0, 11.7, 0, 5.4, 2.6, 5.4, 'glassB')
    for x in (-2.7, 0.0, 2.7):
        for z in (-2.7, 2.7):
            a.box(x, 11.7, z, 0.15, 2.6, 0.15, 'dark')
            a.box(z, 11.7, x, 0.15, 2.6, 0.15, 'dark')
    a.box(0, 13.2, 0, 6.4, 0.4, 6.4, 'accent')
    railing_ring(a, 10.4, 3.0, n=20)
    a.cyl(1.5, 14.8, 1.5, 0.05, 3.0, 'steel', segs=4)
    a.ico(-1.4, 13.8, -1.2, 0.6, 'white', sub=1, scale=(1, 0.5, 1))
    a.box(0, 15.6, 0, 1.4, 0.05, 0.05, 'steel')
    return a.finish(coll)


def flagpole(coll):
    a = Asset('flagpole')
    a.cyl(0, 4.5, 0, 0.07, 9.0, 'steel', segs=6, r2=0.05)
    a.ico(0, 9.05, 0, 0.12, 'steel', sub=0)
    a.box(0.85, 8.1, 0, 1.6, 1.1, 0.04, 'accent')
    a.box(0.85, 8.1, 0.0, 0.5, 1.1, 0.05, 'white')
    return a.finish(coll)


def planter(coll):
    a = Asset('planter')
    a.box(0, 0.3, 0, 2.0, 0.6, 0.8, 'stone')
    a.box(0, 0.58, 0, 1.8, 0.06, 0.6, 'soil')
    rnd = random.Random(9)
    for i in range(9):
        x = -0.75 + (i % 5) * 0.37
        z = -0.15 + (i // 5) * 0.3
        a.ico(x, 0.75 + rnd.random() * 0.1, z, 0.18, ('flowerR', 'flowerY', 'flowerW', 'leafLight')[i % 4], sub=0)
    return a.finish(coll)


def haybale(coll):
    a = Asset('haybale')
    a.cyl(0, 0.8, 0, 0.8, 1.2, 'hay', segs=10, axis='z')
    a.cyl(0, 0.8, 0, 0.81, 0.06, 'yellow', segs=10, axis='z')
    return a.finish(coll)


def signpost(coll):
    a = Asset('signpost')
    a.box(0, 1.4, 0, 0.1, 2.8, 0.1, 'steel')
    for k, (dx, role) in enumerate(((0.75, 'white'), (-0.75, 'white'), (0.65, 'accent'))):
        a.box(dx, 2.55 - k * 0.38, 0, 1.4, 0.3, 0.04, role)
        a.prism_z([(dx + (0.7 if dx > 0 else -0.7), 2.7 - k * 0.38), (dx + (0.7 if dx > 0 else -0.7), 2.4 - k * 0.38),
                   (dx + (0.9 if dx > 0 else -0.9), 2.55 - k * 0.38)], -0.02, 0.02, role)
    return a.finish(coll)


# --- Végétation et rochers ------------------------------------------------------------------------


def pine(coll, name='pine', far=False):
    a = Asset(name)
    if far:
        a.cyl(0, 0.6, 0, 0.25, 1.2, 'trunk', segs=4)
        a.cone(0, 3.6, 0, 1.8, 5.6, 'pine', segs=6)
        return a.finish(coll)
    a.cyl(0, 1.0, 0, 0.2, 2.2, 'trunk', segs=6, r2=0.15)
    tiers = [(2.0, 1.9, 2.2, 'pine'), (3.2, 1.6, 2.0, 'pineLight'), (4.3, 1.25, 1.9, 'pine'), (5.3, 0.9, 1.7, 'pineLight'), (6.2, 0.55, 1.3, 'pine')]
    rnd = random.Random(3)
    for y, r, h, role in tiers:
        f = a.cone(0, y, 0, r, h, role, segs=8)
        # pointes de branches irrégulières
        for face in f:
            pass
    for v in a.bm.verts:
        if v.co.z > 1.6:
            d = Vector((v.co.x, v.co.y, 0))
            if d.length > 0.3:
                v.co.x *= 1 + (rnd.random() - 0.5) * 0.25
                v.co.y *= 1 + (rnd.random() - 0.5) * 0.25
                v.co.z += (rnd.random() - 0.5) * 0.15
    return a.finish(coll)


def oak(coll, name='oak', far=False):
    a = Asset(name)
    if far:
        a.cyl(0, 1.0, 0, 0.3, 2.0, 'trunk', segs=4)
        a.ico(0, 3.6, 0, 2.3, 'leaf', sub=0, scale=(1, 0.85, 1))
        return a.finish(coll)
    a.cyl(0, 1.2, 0, 0.32, 2.4, 'trunk', segs=7, r2=0.22)
    for ang, l in ((0.3, 1.6), (2.4, 1.4), (4.3, 1.5)):
        x, z = math.sin(ang) * l * 0.5, math.cos(ang) * l * 0.5
        a.hexa([(-0.1, 2.2, -0.1), (0.1, 2.2, -0.1), (0.1, 2.2, 0.1), (-0.1, 2.2, 0.1),
                (x * 2 - 0.08, 3.4, z * 2 - 0.08), (x * 2 + 0.08, 3.4, z * 2 - 0.08),
                (x * 2 + 0.08, 3.4, z * 2 + 0.08), (x * 2 - 0.08, 3.4, z * 2 + 0.08)], 'trunk')
    blobs = [(0, 4.0, 0, 2.0, 'leaf'), (1.3, 3.5, 0.5, 1.4, 'leafLight'), (-1.2, 3.6, -0.4, 1.5, 'leaf'),
             (0.3, 3.4, -1.3, 1.3, 'leafDark'), (-0.4, 3.3, 1.3, 1.3, 'leafLight'), (0.2, 5.1, 0.1, 1.3, 'leafLight')]
    for i, (x, y, z, r, role) in enumerate(blobs):
        a.ico(x, y, z, r, role, sub=1, jitter=0.25, seed=i)
    return a.finish(coll)


def birch(coll):
    a = Asset('birch')
    a.cyl(0, 2.2, 0, 0.14, 4.4, 'birch', segs=6, r2=0.09)
    rnd = random.Random(5)
    for k in range(7):
        y = 0.4 + k * 0.6
        ang = rnd.random() * math.tau
        a.box(math.sin(ang) * 0.12, y, math.cos(ang) * 0.12, 0.12, 0.06, 0.06, 'dark', ry=ang)
    for i, (x, y, z, r) in enumerate(((0, 4.6, 0, 1.0), (0.5, 3.8, 0.2, 0.8), (-0.4, 4.0, -0.3, 0.8), (0.1, 5.4, 0, 0.7))):
        a.ico(x, y, z, r, 'birchLeaf', sub=1, scale=(1, 1.3, 1), jitter=0.2, seed=10 + i)
    return a.finish(coll)


def poplar(coll):
    a = Asset('poplar')
    a.cyl(0, 1.0, 0, 0.2, 2.0, 'trunk', segs=6)
    a.ico(0, 5.2, 0, 1.3, 'leaf', sub=1, scale=(1, 3.2, 1), jitter=0.12, seed=2)
    a.ico(0.2, 7.0, 0.1, 0.8, 'leafLight', sub=1, scale=(1, 2.2, 1), jitter=0.12, seed=3)
    return a.finish(coll)


def bush(coll):
    a = Asset('bush')
    for i, (x, z, r, role) in enumerate(((0, 0, 0.8, 'leaf'), (0.6, 0.3, 0.6, 'leafLight'), (-0.5, -0.2, 0.6, 'leafDark'))):
        a.ico(x, r * 0.55, z, r, role, sub=1, scale=(1, 0.75, 1), jitter=0.25, seed=20 + i)
    return a.finish(coll)


def rock(coll, name, seed, flat=0.7, n=18):
    a = Asset(name)
    rnd = random.Random(seed)
    pts = []
    for _ in range(n):
        u, v = rnd.random() * math.tau, math.acos(2 * rnd.random() - 1)
        r = 0.75 + rnd.random() * 0.4
        pts.append((math.sin(v) * math.cos(u) * r * 1.15, math.cos(v) * r * flat, math.sin(v) * math.sin(u) * r))
    a.hull(pts, 'rock')
    return a.finish(coll)


# --- Construction et export -----------------------------------------------------------------------

BUILDERS = [
    house_a, house_b, house_c, house_d,
    lambda c: shop(c, 'shop_a'), lambda c: shop(c, 'shop_b', terrace=True),
    apartment, church, townhall, fountain, garage, station_canopy, station_shop, totem,
    farmhouse, barn, silo, water_tower, chalet, lakehouse, pier, boathouse, lighthouse, turbine, rotor,
    warehouse, container, tank,
    lamp, bench, bin_, hydrant, mailbox, bus_stop, fence, rail_fence, hedge, stone_wall, power_pole, pylon,
    billboard, picnic, tires, barrels, barrier, grandstand, tower, flagpole, planter, haybale, signpost,
    pine, lambda c: pine(c, 'pine_far', far=True), oak, lambda c: oak(c, 'oak_far', far=True), birch, poplar, bush,
    lambda c: rock(c, 'rock_a', 1), lambda c: rock(c, 'rock_b', 2, flat=0.55), lambda c: rock(c, 'rock_c', 3, flat=0.9, n=12),
]


def build_kit():
    coll = bpy.data.collections.get('NEODRIFT_KIT')
    if coll:
        for ob in list(coll.objects):
            me = ob.data
            bpy.data.objects.remove(ob, do_unlink=True)
            if me and me.users == 0:
                bpy.data.meshes.remove(me)
    else:
        coll = bpy.data.collections.new('NEODRIFT_KIT')
        bpy.context.scene.collection.children.link(coll)
    objs = []
    x = 0.0
    row_x, row_y = 0.0, 0.0
    for build in BUILDERS:
        ob = build(coll)
        objs.append(ob)
    # disposition en grille pour la vue (l'origine de chaque modèle reste son propre centre)
    for i, ob in enumerate(objs):
        ob.location = ((i % 10) * 40.0, (i // 10) * 40.0, 0.0)
    return coll, objs


def export_kit(coll, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    for ob in bpy.context.scene.objects:
        if ob is not None:
            ob.select_set(False)
    for ob in coll.objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = coll.objects[0]
    path = os.path.join(out_dir, 'kit.glb')
    bpy.ops.export_scene.gltf(
        filepath=path,
        use_selection=True,
        use_active_scene=True,  # sans quoi les objets sélectionnés des autres scènes partent aussi
        export_format='GLB',
        export_apply=True,
        export_yup=True,
        export_normals=False,  # ombrage par facette calculé par le jeu : sommets partagés, fichier léger
        export_texcoords=False,
        export_materials='EXPORT',
        export_extras=False,
    )
    return path


def report(coll):
    out = {}
    for ob in coll.objects:
        me = ob.data
        xs = [v.co.x for v in me.vertices]
        ys = [v.co.y for v in me.vertices]
        zs = [v.co.z for v in me.vertices]
        tris = sum(len(p.vertices) - 2 for p in me.polygons)
        # dimensions dans le repère du jeu : largeur X, hauteur (Blender Z), profondeur (Blender Y)
        out[ob.name] = dict(tris=tris, x=(round(min(xs), 2), round(max(xs), 2)), y=(round(min(zs), 2), round(max(zs), 2)),
                            z=(round(-max(ys), 2), round(-min(ys), 2)))
    return out


def build_all(out_dir):
    coll, objs = build_kit()
    path = export_kit(coll, out_dir)
    rep = report(coll)
    total = sum(v['tris'] for v in rep.values())
    return {'path': path, 'bytes': os.path.getsize(path), 'assets': len(rep), 'tris': total, 'report': rep}


if __name__ == '__main__' and '--' in sys.argv:
    args = sys.argv[sys.argv.index('--') + 1:]
    out = args[args.index('--out') + 1] if '--out' in args else 'public/models/world'
    print(build_all(out))
