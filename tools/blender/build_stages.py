# Décor des trois mondes de course hors map (neige, automne, rêve), modélisé dans Blender.
# Chaque monde est exporté dans son propre fichier : public/models/stages/<monde>.glb
# (un objet par modèle, matériaux = rôles de couleur, comme le kit de la map : src/world/kit.js).
#
# Réutilise le constructeur de build_world.py (Asset, fenêtres, toits…). Même repère :
# X à droite, Y en haut, Z vers l'avant ; origine au sol, au centre de l'emprise.
# Les rôles « glow… » sont lumineux dans le jeu (lanternes, cristaux, néons).
#
# Usage : blender -b --factory-startup --python tools/blender/build_stages.py -- --out public/models/stages [--only neige]

import math
import os
import random
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_world as bw  # noqa: E402
from build_world import Asset, window, door, gable_roof, chimney, plinth  # noqa: E402

bw.ROLES.update({
    # neige
    'snow': ('#F4F7FB', 0.9, 0.0),
    'snowShade': ('#D6E2EE', 0.9, 0.0),
    'fir': ('#24513F', 0.9, 0.0),
    'firLight': ('#2F6450', 0.9, 0.0),
    'ice': ('#A8D8F2', 0.2, 0.0),
    'iceDeep': ('#6FB0DA', 0.2, 0.0),
    'rockCold': ('#76808F', 0.95, 0.0),
    'rockColdDark': ('#5C6575', 0.95, 0.0),
    'chaletWood': ('#8A5634', 0.9, 0.0),
    'chaletDark': ('#5A341F', 0.9, 0.0),
    'poleOrange': ('#F2661B', 0.6, 0.0),
    'black': ('#1C1D22', 0.7, 0.0),
    'chevRed': ('#D9302A', 0.6, 0.0),
    'carrot': ('#F08A24', 0.8, 0.0),
    'scarf': ('#C8282E', 0.8, 0.0),
    'liftSteel': ('#7C8794', 0.4, 0.7),
    'liftYellow': ('#F2C230', 0.6, 0.0),
    'glowWarm': ('#FFC677', 0.5, 0.0),
    # automne
    'mapleRed': ('#C83A26', 0.9, 0.0),
    'mapleDeep': ('#9E2A20', 0.9, 0.0),
    'leafOrange': ('#E8742A', 0.9, 0.0),
    'leafAmber': ('#F09A32', 0.9, 0.0),
    'leafGold': ('#EBBB3C', 0.9, 0.0),
    'leafOlive': ('#9C9A3A', 0.9, 0.0),
    'leafBrown': ('#8E5530', 0.9, 0.0),
    'pineDeep': ('#2D5A3E', 0.9, 0.0),
    'pumpkin': ('#E9762A', 0.8, 0.0),
    'stem': ('#5D7A33', 0.9, 0.0),
    'roofSlate': ('#4E4A4C', 0.85, 0.0),
    'stoneWarm': ('#A79782', 0.95, 0.0),
    'stoneWarmDark': ('#837461', 0.95, 0.0),
    'vine': ('#7A8A34', 0.9, 0.0),
    'vineRed': ('#A8452E', 0.9, 0.0),
    'grape': ('#4E2A55', 0.8, 0.0),
    'plank': ('#9A6A42', 0.9, 0.0),
    'plankDark': ('#6A4428', 0.9, 0.0),
    'cream': ('#F1E6CF', 0.85, 0.0),
    'chevYellow': ('#F2C230', 0.6, 0.0),
    'straw': ('#E0BE62', 0.95, 0.0),
    'cloth': ('#3E5F8A', 0.9, 0.0),
    # rêve
    'capPink': ('#F2629E', 0.5, 0.0),
    'capAqua': ('#5FD3E6', 0.5, 0.0),
    'capViolet': ('#9A6BE0', 0.5, 0.0),
    'capUnder': ('#B23A78', 0.8, 0.0),
    'dots': ('#FFF3FA', 0.6, 0.0),
    'stemCream': ('#F6E8D6', 0.8, 0.0),
    'crystal': ('#9DF2FF', 0.15, 0.0),
    'crystalPink': ('#FFB3EC', 0.15, 0.0),
    'lilac': ('#9C86CC', 0.9, 0.0),
    'lilacDark': ('#6E5AA0', 0.9, 0.0),
    'mint': ('#8FE0BC', 0.9, 0.0),
    'peach': ('#FFC2A0', 0.9, 0.0),
    'candy': ('#FF7FB8', 0.6, 0.0),
    'candyWhite': ('#FFF4FA', 0.6, 0.0),
    'pearl': ('#FFE3F6', 0.25, 0.1),
    'gold': ('#F2C14E', 0.35, 0.7),
    'obsidian': ('#2B2248', 0.3, 0.2),
    'teal': ('#46CFC0', 0.4, 0.0),
    'spiral': ('#F3D2B0', 0.8, 0.0),
    'leafPink': ('#FF9AD5', 0.8, 0.0),
    'leafLilac': ('#C9A0FF', 0.8, 0.0),
    'coral': ('#FF8A73', 0.8, 0.0),
    'glowCyan': ('#7CF3FF', 0.5, 0.0),
    'glowPink': ('#FF7ADB', 0.5, 0.0),
    'glowViolet': ('#B98BFF', 0.5, 0.0),
    'glowGold': ('#FFE08A', 0.5, 0.0),
})

_base_material = bw.material


def material(role):
    m = _base_material(role) if role in bw.ROLES and not role.startswith('glow') else None
    if m is not None:
        return m
    m = bpy.data.materials.get(role) or bpy.data.materials.new(role)
    m.use_nodes = True
    col, rough, metal = bw.ROLES[role]
    rgba = bw.hex_rgba(col)
    bsdf = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = rgba
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Emission Color'].default_value = rgba
    bsdf.inputs['Emission Strength'].default_value = 3.0
    m.diffuse_color = rgba
    return m


bw.material = material


# --- Aides de modélisation ------------------------------------------------------------------------


def verts_of(faces):
    return list({v for f in faces for v in f.verts})


def jitter(a, faces, amount, seed, keep_base=True):
    """Déforme légèrement les sommets (formes plus organiques)."""
    rnd = random.Random(seed)
    vs = verts_of(faces)
    if not vs:
        return
    zmin = min(v.co.z for v in vs)
    for v in vs:
        if keep_base and v.co.z < zmin + 0.01:
            continue
        v.co.x += (rnd.random() - 0.5) * amount
        v.co.y += (rnd.random() - 0.5) * amount
        v.co.z += (rnd.random() - 0.5) * amount * 0.6


def snowy_tier(a, y, r, h, leaf, seed, snow='snow', segs=8):
    """Étage de sapin + calotte de neige posée sur le haut, au bord festonné."""
    tier = a.cone(0, y, 0, r, h, leaf, segs=segs)
    jitter(a, tier, r * 0.18, seed)
    f = 0.42
    rc = r * (1 - f) * 1.1
    hc = h * (1 - f) + 0.06
    cap = a.cone(0, y - h / 2 + h * f + hc / 2, 0, rc, hc, snow, segs=segs)
    rnd = random.Random(seed + 7)
    vs = verts_of(cap)
    zmin = min(v.co.z for v in vs)
    for v in vs:
        if v.co.z < zmin + 0.01:
            v.co.z -= rnd.random() * 0.25 * h
            v.co.x *= 1.04
            v.co.y *= 1.04


def ring_xy(a, cy, radius, thick, depth, role, n=28, a0=0.0, a1=math.tau, cx=0.0):
    """Anneau vertical (plan XY), fait de n tronçons."""
    for k in range(n):
        t0 = a0 + (a1 - a0) * k / n
        t1 = a0 + (a1 - a0) * (k + 1) / n
        ri, ro = radius - thick / 2, radius + thick / 2
        pts = []
        for z in (-depth / 2, depth / 2):
            for r, t in ((ri, t0), (ro, t0), (ro, t1), (ri, t1)):
                pts.append((cx + math.cos(t) * r, cy + math.sin(t) * r, z))
        a.hexa(pts, role)


def ring_xz(a, cy, radius, thick, height, role, n=24):
    """Anneau horizontal (plan XZ)."""
    for k in range(n):
        t0 = math.tau * k / n
        t1 = math.tau * (k + 1) / n
        ri, ro = radius - thick / 2, radius + thick / 2
        pts = []
        for y in (cy - height / 2, cy + height / 2):
            for r, t in ((ri, t0), (ro, t0), (ro, t1), (ri, t1)):
                pts.append((math.cos(t) * r, y, math.sin(t) * r))
        a.hexa(pts, role)


def rock_hull(a, seed, sx, sy, sz, role, n=16, cy=0.0, cx=0.0, cz=0.0):
    rnd = random.Random(seed)
    pts = []
    for _ in range(n):
        u, v = rnd.random() * math.tau, math.acos(2 * rnd.random() - 1)
        r = 0.78 + rnd.random() * 0.35
        pts.append((cx + math.sin(v) * math.cos(u) * r * sx, cy + max(-0.2, math.cos(v)) * r * sy, cz + math.sin(v) * math.sin(u) * r * sz))
    return a.hull(pts, role), pts


def chevron_sign(a, board, arrow, post='black'):
    """Panneau de virage : poteau + panneau à chevrons (face vers +Z)."""
    a.cyl(0, 0.75, -0.05, 0.06, 1.5, post, segs=6)
    a.box(0, 1.6, 0, 1.3, 0.9, 0.08, board)
    for dx in (-0.36, 0.06):
        a.hexa([(dx, 1.25, 0.05), (dx + 0.16, 1.25, 0.05), (dx + 0.38, 1.6, 0.05), (dx + 0.22, 1.6, 0.05),
                (dx, 1.25, 0.08), (dx + 0.16, 1.25, 0.08), (dx + 0.38, 1.6, 0.08), (dx + 0.22, 1.6, 0.08)], arrow)
        a.hexa([(dx + 0.22, 1.6, 0.05), (dx + 0.38, 1.6, 0.05), (dx + 0.16, 1.95, 0.05), (dx, 1.95, 0.05),
                (dx + 0.22, 1.6, 0.08), (dx + 0.38, 1.6, 0.08), (dx + 0.16, 1.95, 0.08), (dx, 1.95, 0.08)], arrow)


def lantern_post(a, wood, glow, cap):
    a.cyl(0, 1.2, 0, 0.09, 2.4, wood, segs=6)
    a.box(0, 2.35, 0.25, 0.08, 0.08, 0.55, wood)
    a.box(0, 2.05, 0.48, 0.32, 0.42, 0.32, glow)
    a.cone(0, 2.38, 0.48, 0.3, 0.26, cap, segs=4)


# --- Monde de neige -------------------------------------------------------------------------------


def n_pine(coll, name, tiers, seed, scale=1.0):
    a = Asset(name)
    a.cyl(0, 0.9 * scale, 0, 0.22 * scale, 1.8 * scale, 'chaletDark', segs=6, r2=0.16 * scale)
    for k, (y, r, h) in enumerate(tiers):
        snowy_tier(a, y * scale, r * scale, h * scale, 'fir' if k % 2 == 0 else 'firLight', seed + k * 13)
    return a.finish(coll)


def n_pine_far(coll):
    a = Asset('n_pine_far')
    a.cyl(0, 0.6, 0, 0.25, 1.2, 'chaletDark', segs=4)
    a.cone(0, 3.6, 0, 1.9, 5.8, 'fir', segs=6)
    a.cone(0, 5.0, 0, 1.0, 3.2, 'snow', segs=6)
    return a.finish(coll)


def n_rock(coll, name, seed, sx, sy, sz):
    a = Asset(name)
    _, pts = rock_hull(a, seed, sx, sy, sz, 'rockCold', n=18)
    top = max(p[1] for p in pts)
    cap = [(p[0] * 1.05, p[1] + 0.08, p[2] * 1.05) for p in pts if p[1] > top * 0.45]
    cap += [(p[0] * 0.8, top + 0.18, p[2] * 0.8) for p in pts if p[1] > top * 0.75]
    if len(cap) >= 4:
        a.hull(cap, 'snow')
    return a.finish(coll)


def n_chalet(coll, name='n_chalet', w=10.0, d=9.0, floors=2):
    a = Asset(name)
    plinth(a, w, d, h=0.6, role='rockColdDark')
    a.box(0, 1.6, 0, w, 3.2, d, 'rockCold')
    if floors > 1:
        a.box(0, 4.5, 0, w, 2.6, d, 'chaletWood')
        for y in [3.4 + 0.34 * k for k in range(8)]:
            for side in (-1, 1):
                a.box(side * (w / 2 + 0.03), y, 0, 0.06, 0.06, d, 'chaletDark')
    with bw.on_face(a, w, d, 'front'):
        door(a, -2.2, w=1.2, role='chaletDark', glass_top=False, step=True)
        for x in (0.6, 3.0):
            window(a, x, 1.7, w=1.1, h=1.1, shutters=True, frame='chaletDark', sill='rockColdDark')
        if floors > 1:
            for x in (-2.6, 0.0, 2.6):
                window(a, x, 4.6, w=1.0, h=1.3, frame='chaletDark', sill='chaletDark', bars=False)
            a.box(0, 3.25, 0.75, w + 0.4, 0.2, 1.5, 'chaletDark')
            for i in range(21):
                a.box(-w / 2 + 0.1 + i * (w - 0.2) / 20, 3.75, 1.45, 0.22, 0.85, 0.06, 'chaletWood')
            a.box(0, 4.22, 1.45, w + 0.4, 0.1, 0.14, 'chaletDark')
            a.box(0, 4.32, 1.45, w + 0.4, 0.14, 0.3, 'snow')  # neige sur la rambarde
    with bw.on_face(a, w, d, 'back'):
        for x in (-2.4, 2.4):
            window(a, x, 1.7, w=1.0, h=1.0, frame='chaletDark', sill='rockColdDark')
    for side in ('left', 'right'):
        with bw.on_face(a, w, d, side):
            window(a, 0, 1.7 if floors == 1 else 4.5, w=1.0, h=1.2, shutters=True, frame='chaletDark', sill='chaletDark')
    y0 = 5.8 if floors > 1 else 3.2
    gable_roof(a, w, d, y0, 3.6, ov=1.5, ovx=1.2, thick=0.3, role='chaletDark', gable='chaletWood', ridge='z')
    # épaisse couche de neige sur le toit, débordant un peu
    gable_roof(a, w + 0.2, d + 0.1, y0 + 0.32, 3.6, ov=1.55, ovx=1.25, thick=0.42, role='snow', gable='chaletWood', ridge='z')
    chimney(a, 2.2, -1.8, y0 + 2.2, 2.4, role='rockCold')
    a.box(2.2, y0 + 4.75, -1.8, 1.05, 0.22, 1.05, 'snow')
    with a.at(-w / 2 - 0.6, 0, -1.0):  # tas de bois sous la neige
        for k in range(3):
            for j in range(5):
                a.cyl(0, 0.2 + k * 0.36, -1.2 + j * 0.6, 0.17, 1.0, 'chaletWood', segs=6, axis='x')
        a.box(0, 1.25, 0, 1.1, 0.2, 3.2, 'snow')
    return a.finish(coll)


def n_pole(coll):
    a = Asset('n_pole')
    a.cyl(0, 0.9, 0, 0.045, 1.8, 'poleOrange', segs=6)
    a.cyl(0, 1.62, 0, 0.05, 0.3, 'black', segs=6)
    a.cyl(0, 0.08, 0, 0.18, 0.18, 'snow', segs=6, r2=0.05)
    return a.finish(coll)


def n_chevron(coll):
    a = Asset('n_chevron')
    chevron_sign(a, 'chevRed', 'white')
    a.box(0, 2.1, 0, 1.36, 0.1, 0.16, 'snow')
    return a.finish(coll)


def n_pylon(coll):
    """Pylône de télésiège : fût en treillis, potence, balanciers à galets."""
    a = Asset('n_pylon')
    a.box(0, 0.3, 0, 1.6, 0.6, 1.6, 'rockCold')
    for sx in (-1, 1):
        for sz in (-1, 1):
            a.hexa([(sx * 0.6 - 0.07, 0.6, sz * 0.6 - 0.07), (sx * 0.6 + 0.07, 0.6, sz * 0.6 - 0.07),
                    (sx * 0.6 + 0.07, 0.6, sz * 0.6 + 0.07), (sx * 0.6 - 0.07, 0.6, sz * 0.6 + 0.07),
                    (sx * 0.22 - 0.06, 11.0, sz * 0.22 - 0.06), (sx * 0.22 + 0.06, 11.0, sz * 0.22 - 0.06),
                    (sx * 0.22 + 0.06, 11.0, sz * 0.22 + 0.06), (sx * 0.22 - 0.06, 11.0, sz * 0.22 + 0.06)], 'liftSteel')
    for k in range(6):
        y = 1.6 + k * 1.6
        s = 0.6 - (y - 0.6) / 10.4 * 0.38
        a.box(0, y, s, 2 * s, 0.07, 0.07, 'liftSteel')
        a.box(0, y, -s, 2 * s, 0.07, 0.07, 'liftSteel')
        a.box(s, y, 0, 0.07, 0.07, 2 * s, 'liftSteel')
        a.box(-s, y, 0, 0.07, 0.07, 2 * s, 'liftSteel')
    a.box(0, 11.2, 0, 6.2, 0.35, 0.5, 'liftYellow')
    for sx in (-2.8, 2.8):
        a.box(sx, 10.75, 0, 0.18, 0.6, 0.18, 'liftSteel')
        a.box(sx, 10.4, 0, 0.3, 0.16, 2.0, 'liftSteel')
        for gz in (-0.8, -0.27, 0.27, 0.8):
            a.cyl(sx, 10.28, gz, 0.15, 0.12, 'black', segs=8, axis='x')
    a.box(0, 11.5, 0, 6.3, 0.12, 0.6, 'snow')
    return a.finish(coll)


def n_chair(coll):
    """Siège de télésiège (accroché au câble par le jeu)."""
    a = Asset('n_chair')
    a.box(0, -0.2, 0, 0.12, 0.4, 0.12, 'black')
    a.box(0, -2.0, 0, 0.08, 3.6, 0.08, 'liftSteel')
    a.box(0, -3.8, 0.2, 1.8, 0.1, 0.6, 'liftSteel')
    a.box(0, -3.4, -0.08, 1.8, 0.7, 0.08, 'liftYellow')
    a.box(0, -3.7, 0.25, 1.75, 0.1, 0.5, 'liftYellow')
    a.box(0, -2.9, 0.15, 1.9, 0.06, 0.06, 'liftSteel')
    return a.finish(coll)


def n_snowman(coll):
    a = Asset('n_snowman')
    a.ico(0, 0.55, 0, 0.62, 'snow', sub=2)
    a.ico(0, 1.38, 0, 0.44, 'snow', sub=2)
    a.ico(0, 1.98, 0, 0.32, 'snow', sub=2)
    a.cone(0, 1.98, 0.42, 0.06, 0.3, 'carrot', segs=6)
    for ex in (-0.11, 0.11):
        a.ico(ex, 2.08, 0.27, 0.04, 'black', sub=1)
    for k in range(3):
        a.ico(0, 1.2 + k * 0.16, 0.42 - k * 0.02, 0.045, 'black', sub=1)
    a.cyl(0, 1.7, 0, 0.36, 0.14, 'scarf', segs=10)
    a.box(0.22, 1.5, 0.3, 0.12, 0.42, 0.05, 'scarf')
    a.cyl(0, 2.26, 0, 0.3, 0.05, 'black', segs=10)
    a.cyl(0, 2.42, 0, 0.2, 0.3, 'black', segs=10)
    for s in (-1, 1):
        a.hexa([(s * 0.38, 1.4, -0.02), (s * 0.4, 1.4, 0.02), (s * 0.4, 1.44, 0.02), (s * 0.38, 1.44, -0.02),
                (s * 0.95, 1.85, -0.02), (s * 0.97, 1.85, 0.02), (s * 0.97, 1.89, 0.02), (s * 0.95, 1.89, -0.02)], 'chaletDark')
    return a.finish(coll)


def n_fence(coll):
    """Barrière à neige en lattes de bois, 6 m, couverte de neige."""
    a = Asset('n_fence')
    for x in (-3, 0, 3):
        a.box(x, 0.7, 0, 0.12, 1.4, 0.12, 'chaletDark')
    for y in (0.45, 1.05):
        a.box(0, y, 0.08, 6.1, 0.1, 0.05, 'chaletDark')
    for i in range(25):
        a.box(-3 + i * 0.25, 0.75, 0.12, 0.12, 1.1, 0.03, 'chaletWood')
    a.box(0, 1.33, 0.1, 6.2, 0.1, 0.22, 'snow')
    a.box(0, 0.1, 0.1, 6.3, 0.25, 0.7, 'snow')
    return a.finish(coll)


def n_lantern(coll):
    a = Asset('n_lantern')
    lantern_post(a, 'chaletDark', 'glowWarm', 'snow')
    a.cyl(0, 0.1, 0, 0.35, 0.2, 'snow', segs=8, r2=0.15)
    return a.finish(coll)


def n_ice(coll):
    """Pics de glace au bord du lac gelé."""
    a = Asset('n_ice')
    rnd = random.Random(41)
    for k in range(7):
        ang = rnd.random() * math.tau
        rr = 0.2 + rnd.random() * 0.9
        h = 1.0 + rnd.random() * 2.4
        x, z = math.cos(ang) * rr, math.sin(ang) * rr
        f = a.cone(x, h / 2, z, 0.22 + rnd.random() * 0.25, h, 'ice' if k % 2 else 'iceDeep', segs=5)
        vs = verts_of(f)
        tip = max(vs, key=lambda v: v.co.z)
        tip.co.x += (x) * 0.25
        tip.co.y -= (z) * 0.25
    return a.finish(coll)


def n_drift(coll):
    """Congère : petite butte de neige en bord de route (tas de déneigement)."""
    a = Asset('n_drift')
    for i, (x, z, r) in enumerate(((0, 0, 1.2), (1.1, 0.3, 0.8), (-1.0, -0.2, 0.9))):
        a.ico(x, 0.0, z, r, 'snow' if i else 'snowShade', sub=1, scale=(1.4, 0.55, 1), jitter=0.2, seed=60 + i)
    return a.finish(coll)


def n_hut(coll):
    """Cabane du départ : petite cabane de chronométrage avec auvent."""
    return n_chalet(coll, 'n_hut', w=6.0, d=5.0, floors=1)


# --- Monde d'automne ------------------------------------------------------------------------------


def a_tree(coll, name, colors, seed, trunk='plankDark', height=1.0, wide=1.0):
    a = Asset(name)
    a.cyl(0, 1.3 * height, 0, 0.3, 2.6 * height, trunk, segs=7, r2=0.2)
    for ang, l in ((0.3, 1.6), (2.4, 1.4), (4.3, 1.5)):
        x, z = math.sin(ang) * l * 0.5 * wide, math.cos(ang) * l * 0.5 * wide
        a.hexa([(-0.1, 2.3 * height, -0.1), (0.1, 2.3 * height, -0.1), (0.1, 2.3 * height, 0.1), (-0.1, 2.3 * height, 0.1),
                (x * 2 - 0.08, 3.5 * height, z * 2 - 0.08), (x * 2 + 0.08, 3.5 * height, z * 2 - 0.08),
                (x * 2 + 0.08, 3.5 * height, z * 2 + 0.08), (x * 2 - 0.08, 3.5 * height, z * 2 + 0.08)], trunk)
    blobs = [(0, 4.3, 0, 2.2), (1.4, 3.7, 0.5, 1.5), (-1.3, 3.8, -0.4, 1.6), (0.3, 3.6, -1.4, 1.4),
             (-0.4, 3.5, 1.4, 1.4), (0.2, 5.5, 0.1, 1.4), (1.0, 4.8, -0.6, 1.1)]
    for i, (x, y, z, r) in enumerate(blobs):
        a.ico(x * wide, y * height, z * wide, r * wide, colors[i % len(colors)], sub=1, jitter=0.28, seed=seed + i)
    return a.finish(coll)


def a_birch(coll):
    a = Asset('a_birch')
    a.cyl(0, 2.5, 0, 0.15, 5.0, 'birch', segs=6, r2=0.09)
    rnd = random.Random(8)
    for k in range(8):
        y = 0.4 + k * 0.6
        ang = rnd.random() * math.tau
        a.box(math.sin(ang) * 0.13, y, math.cos(ang) * 0.13, 0.13, 0.06, 0.06, 'dark', ry=ang)
    for i, (x, y, z, r) in enumerate(((0, 5.0, 0, 1.05), (0.55, 4.2, 0.2, 0.85), (-0.45, 4.4, -0.3, 0.85), (0.1, 5.9, 0, 0.75), (-0.2, 3.6, 0.4, 0.6))):
        a.ico(x, y, z, r, 'leafGold' if i % 2 == 0 else 'leafAmber', sub=1, scale=(1, 1.3, 1), jitter=0.22, seed=30 + i)
    return a.finish(coll)


def a_pine(coll):
    a = Asset('a_pine')
    a.cyl(0, 1.0, 0, 0.2, 2.2, 'plankDark', segs=6, r2=0.15)
    for k, (y, r, h) in enumerate(((2.1, 2.0, 2.3), (3.3, 1.65, 2.1), (4.4, 1.3, 1.9), (5.4, 0.92, 1.7), (6.3, 0.55, 1.3))):
        f = a.cone(0, y, 0, r, h, 'pineDeep' if k % 2 == 0 else 'pine', segs=8)
        jitter(a, f, r * 0.15, 70 + k)
    return a.finish(coll)


def a_tree_far(coll, name, role):
    a = Asset(name)
    a.cyl(0, 1.2, 0, 0.3, 2.4, 'plankDark', segs=4)
    a.ico(0, 4.2, 0, 2.6, role, sub=0, scale=(1, 0.9, 1))
    return a.finish(coll)


def a_bush(coll):
    a = Asset('a_bush')
    for i, (x, z, r, role) in enumerate(((0, 0, 0.85, 'mapleRed'), (0.65, 0.3, 0.6, 'leafOrange'), (-0.55, -0.2, 0.6, 'mapleDeep'))):
        a.ico(x, r * 0.55, z, r, role, sub=1, scale=(1, 0.75, 1), jitter=0.25, seed=80 + i)
    return a.finish(coll)


def a_haybale(coll):
    a = Asset('a_haybale')
    a.cyl(0, 0.75, 0, 0.75, 1.3, 'straw', segs=14, axis='x')
    for x in (-0.66, 0.66):
        a.cyl(x, 0.75, 0, 0.6, 0.02, 'hay', segs=14, axis='x')
    for x in (-0.3, 0.3):
        a.cyl(x, 0.75, 0, 0.765, 0.05, 'hay', segs=14, axis='x')
    return a.finish(coll)


def a_pumpkins(coll):
    a = Asset('a_pumpkins')
    for i, (x, z, r) in enumerate(((0, 0, 0.45), (0.75, 0.35, 0.32), (-0.6, 0.3, 0.36), (0.2, -0.7, 0.28))):
        a.ico(x, r * 0.75, z, r, 'pumpkin', sub=2, scale=(1, 0.78, 1))
        for k in range(6):
            ang = k * math.tau / 6
            a.box(x + math.cos(ang) * r * 0.98, r * 0.75, z + math.sin(ang) * r * 0.98, 0.05, r * 1.3, 0.05, 'leafOrange', ry=-ang)
        a.cyl(x, r * 1.5, z, 0.05, 0.2, 'stem', segs=5)
    return a.finish(coll)


def a_barn(coll):
    """Grange rouge à toit en mansarde, portes à croisillons blancs."""
    a = Asset('a_barn')
    w, d = 12.0, 16.0
    plinth(a, w, d, h=0.5, role='stoneWarm')
    a.box(0, 2.6, 0, w, 5.2, d, 'barn')
    # toit en mansarde (profil le long de Z)
    prof = [(-w / 2 - 0.5, 5.0), (-w / 2 + 1.4, 8.0), (0, 9.4), (w / 2 - 1.4, 8.0), (w / 2 + 0.5, 5.0),
            (w / 2 + 0.2, 5.0), (w / 2 - 1.6, 7.7), (0, 9.0), (-w / 2 + 1.6, 7.7), (-w / 2 - 0.2, 5.0)]
    a.prism_z([prof[0], prof[1], prof[6 + 2], prof[9]], -d / 2 - 0.4, d / 2 + 0.4, 'roofSlate')
    a.prism_z([prof[1], prof[2], prof[7], prof[8]], -d / 2 - 0.4, d / 2 + 0.4, 'roofSlate')
    a.prism_z([prof[2], prof[3], prof[6], prof[7]], -d / 2 - 0.4, d / 2 + 0.4, 'roofSlate')
    a.prism_z([prof[3], prof[4], prof[5], prof[6]], -d / 2 - 0.4, d / 2 + 0.4, 'roofSlate')
    for s in (-1, 1):
        a.prism_z([(-w / 2, 5.0), (-w / 2 + 1.5, 7.85), (0, 9.2), (w / 2 - 1.5, 7.85), (w / 2, 5.0)], s * d / 2 - 0.05, s * d / 2 + 0.05, 'barn')
    with bw.on_face(a, w, d, 'front'):
        a.box(0, 2.0, 0.04, 4.4, 4.0, 0.08, 'barn')
        for x0 in (-2.2, 0.0):
            a.box(x0 + 1.1, 2.0, 0.1, 2.2, 0.16, 0.05, 'white')
            for k, (p, q) in enumerate((((x0, 0.0), (x0 + 2.2, 4.0)), ((x0, 4.0), (x0 + 2.2, 0.0)))):
                mx, my = (p[0] + q[0]) / 2, (p[1] + q[1]) / 2
                ang = math.atan2(q[1] - p[1], q[0] - p[0])
                L = math.hypot(q[0] - p[0], q[1] - p[1])
                hw = 0.08
                dx, dy = math.cos(ang) * L / 2, math.sin(ang) * L / 2
                nx, ny = -math.sin(ang) * hw, math.cos(ang) * hw
                pts = [(mx - dx - nx, my - dy - ny, 0.09), (mx + dx - nx, my + dy - ny, 0.09), (mx + dx + nx, my + dy + ny, 0.09), (mx - dx + nx, my - dy + ny, 0.09)]
                a.hexa(pts + [(px, py, 0.13) for px, py, _ in pts], 'white')
        a.box(0, 4.1, 0.1, 4.7, 0.2, 0.06, 'white')
        for s in (-1, 1):
            a.box(s * 2.3, 2.0, 0.1, 0.2, 4.1, 0.06, 'white')
        window(a, 0, 6.8, w=1.4, h=1.2, frame='white', sill='white', bars=True)
    for side in ('left', 'right'):
        with bw.on_face(a, w, d, side):
            for x in (-4.5, 0, 4.5):
                window(a, x, 3.0, w=1.0, h=0.9, frame='white', sill='white')
    return a.finish(coll)


def a_silo(coll):
    a = Asset('a_silo')
    a.cyl(0, 6.0, 0, 2.4, 12.0, 'stoneWarm', segs=16)
    for k in range(6):
        a.cyl(0, 1.5 + k * 2.0, 0, 2.43, 0.12, 'stoneWarmDark', segs=16)
    f = a.ico(0, 12.0, 0, 2.45, 'roofSlate', sub=2, scale=(1, 0.6, 1))
    for v in verts_of(f):
        if v.co.z < 12.0:
            v.co.z = 12.0
    a.box(0, 6.0, 2.45, 0.6, 12.0, 0.2, 'plankDark')
    return a.finish(coll)


def a_farmhouse(coll):
    """Maison de ferme en pierre, volets verts, toit d'ardoise."""
    a = Asset('a_farmhouse')
    w, d = 11.0, 8.0
    plinth(a, w, d, h=0.4, role='stoneWarmDark')
    a.box(0, 2.9, 0, w, 5.8, d, 'stoneWarm')
    for y in (0.4, 5.6):
        a.box(0, y, 0, w + 0.1, 0.18, d + 0.1, 'stoneWarmDark')
    with bw.on_face(a, w, d, 'front'):
        door(a, 0, w=1.3, role='plankDark', canopy=True)
        for x in (-3.2, 3.2):
            window(a, x, 1.6, w=1.1, h=1.3, shutters=True, frame='cream', sill='cream')
        for x in (-3.2, 0, 3.2):
            window(a, x, 4.3, w=1.0, h=1.2, shutters=True, frame='cream', sill='cream')
    with bw.on_face(a, w, d, 'back'):
        for x in (-2.5, 2.5):
            window(a, x, 1.6, w=1.0, h=1.2, frame='cream', sill='cream')
            window(a, x, 4.3, w=1.0, h=1.2, frame='cream', sill='cream')
    gable_roof(a, w, d, 5.8, 2.8, ov=0.6, ovx=0.5, thick=0.25, role='roofSlate', gable='stoneWarm')
    chimney(a, -3.2, 0.8, 7.0, 2.0, role='stoneWarm')
    # vigne vierge rouge sur la façade
    for i, (x, y, r) in enumerate(((4.6, 1.5, 0.9), (4.9, 3.2, 1.0), (4.3, 4.8, 0.8), (-4.8, 1.2, 0.7))):
        a.ico(x, y, d / 2 + 0.2, r, 'vineRed' if i % 2 == 0 else 'leafOrange', sub=1, scale=(1, 1, 0.35), jitter=0.3, seed=90 + i)
    return a.finish(coll)


def a_fence(coll):
    a = Asset('a_fence')
    for x in (-3, 0, 3):
        a.box(x, 0.6, 0, 0.14, 1.2, 0.14, 'plankDark')
    for y in (0.45, 0.95):
        a.box(0, y, 0.09, 6.1, 0.14, 0.06, 'plank')
    return a.finish(coll)


def a_wall(coll):
    """Muret de pierres sèches, 6 m."""
    a = Asset('a_wall')
    rnd = random.Random(12)
    for row in range(3):
        x = -3.0 + (0.25 if row % 2 else 0)
        while x < 3.0:
            L = 0.45 + rnd.random() * 0.45
            h = 0.28 + rnd.random() * 0.1
            a.box(min(x + L / 2, 2.95), 0.16 + row * 0.3, (rnd.random() - 0.5) * 0.06, min(L, 3.0 - x) - 0.04, h, 0.7 - row * 0.08,
                  'stoneWarm' if rnd.random() > 0.35 else 'stoneWarmDark', ry=(rnd.random() - 0.5) * 0.08)
            x += L
    for i in range(4):
        a.ico(-2.4 + i * 1.6, 1.0, 0, 0.35, 'leafOrange' if i % 2 else 'mapleRed', sub=1, scale=(1.4, 0.5, 1), jitter=0.3, seed=110 + i)
    return a.finish(coll)


def a_vines(coll):
    """Rang de vigne de 6 m : piquets, fils, feuillage doré et rouge, grappes."""
    a = Asset('a_vines')
    for x in (-3, 0, 3):
        a.box(x, 0.8, 0, 0.08, 1.6, 0.08, 'plankDark')
    for y in (0.7, 1.2):
        a.box(0, y, 0, 6.0, 0.02, 0.02, 'metal')
    rnd = random.Random(14)
    for i in range(9):
        x = -2.7 + i * 0.68
        a.ico(x, 1.05, 0, 0.42, ['vine', 'leafGold', 'vineRed', 'leafAmber'][i % 4], sub=1, scale=(1.1, 0.9, 0.7), jitter=0.3, seed=120 + i)
        if rnd.random() > 0.35:
            a.ico(x + 0.1, 0.62, 0.25 * (1 if i % 2 else -1), 0.12, 'grape', sub=1, scale=(1, 1.5, 1))
    for x in (-2.9, -1.4, 0.2, 1.6):
        a.cyl(x, 0.35, 0, 0.06, 0.7, 'plankDark', segs=5)
    return a.finish(coll)


def a_cover(coll):
    """Pont couvert en bois (habillage posé sur le pont de la route) : 24 m de long, 12 m de large."""
    a = Asset('a_cover')
    L, W = 24.0, 12.4
    for s in (-1, 1):
        x = s * W / 2
        for k in range(9):
            z = -L / 2 + k * L / 8
            a.box(x, 2.4, z, 0.35, 4.8, 0.35, 'plankDark')
        a.box(x, 0.65, 0, 0.18, 1.1, L, 'plank')  # parapet
        a.box(x, 4.55, 0, 0.3, 0.5, L + 0.4, 'plankDark')
        for k in range(8):
            z = -L / 2 + (k + 0.5) * L / 8
            a.box(x, 3.6, z, 0.12, 1.4, L / 8 - 0.5, 'plank')  # bardage haut (fenêtres en dessous)
        for k in range(8):  # croix de Saint-André
            z0 = -L / 2 + k * L / 8
            a.hexa([(x - 0.06, 1.2, z0 + 0.2), (x + 0.06, 1.2, z0 + 0.2), (x + 0.06, 1.3, z0 + 0.2), (x - 0.06, 1.3, z0 + 0.2),
                    (x - 0.06, 2.8, z0 + L / 8 - 0.2), (x + 0.06, 2.8, z0 + L / 8 - 0.2), (x + 0.06, 2.9, z0 + L / 8 - 0.2), (x - 0.06, 2.9, z0 + L / 8 - 0.2)], 'plankDark')
    for k in range(5):
        z = -L / 2 + k * L / 4
        a.box(0, 4.75, z, W + 0.4, 0.25, 0.3, 'plankDark')
    gable_roof(a, W, L, 4.8, 2.6, ov=0.8, ovx=0.7, thick=0.25, role='roofSlate', gable='plank', ridge='z')
    for s in (-1, 1):
        a.box(0, 5.4, s * (L / 2 + 0.05), W * 0.6, 0.7, 0.1, 'cream')  # fronton peint
    return a.finish(coll)


def a_leaves(coll):
    """Tapis de feuilles mortes (posé au sol)."""
    a = Asset('a_leaves')
    rnd = random.Random(31)
    for i in range(14):
        ang = rnd.random() * math.tau
        r = rnd.random() * 1.6
        x, z = math.cos(ang) * r, math.sin(ang) * r
        a.box(x, 0.04 + i * 0.002, z, 0.5 + rnd.random() * 0.5, 0.05, 0.4 + rnd.random() * 0.4,
              ['leafOrange', 'mapleRed', 'leafGold', 'leafBrown'][i % 4], ry=rnd.random() * 3)
    return a.finish(coll)


def a_chevron(coll):
    a = Asset('a_chevron')
    chevron_sign(a, 'chevYellow', 'black', post='plankDark')
    return a.finish(coll)


def a_lamp(coll):
    a = Asset('a_lamp')
    lantern_post(a, 'black', 'glowWarm', 'black')
    return a.finish(coll)


def a_scarecrow(coll):
    a = Asset('a_scarecrow')
    a.box(0, 1.2, 0, 0.1, 2.4, 0.1, 'plankDark')
    a.box(0, 1.75, 0, 1.6, 0.08, 0.08, 'plankDark')
    a.box(0, 1.45, 0, 0.6, 0.8, 0.3, 'cloth')
    for s in (-1, 1):
        a.box(s * 0.55, 1.72, 0, 0.5, 0.18, 0.2, 'cloth')
        a.cone(s * 0.85, 1.72, 0, 0.12, 0.3, 'straw', segs=5)
    a.ico(0, 2.12, 0, 0.24, 'cream', sub=1)
    a.cyl(0, 2.33, 0, 0.42, 0.04, 'straw', segs=10)
    a.cone(0, 2.48, 0, 0.22, 0.3, 'straw', segs=10)
    return a.finish(coll)


def a_crates(coll):
    """Étal de la ferme : caisses de pommes et de courges."""
    a = Asset('a_crates')
    for i, (x, z, top) in enumerate(((0, 0, 'mapleRed'), (0.9, 0.1, 'pumpkin'), (0.45, -0.2, 'leafGold'))):
        y = 0.25 if i < 2 else 0.75
        a.box(x, y, z, 0.8, 0.5, 0.55, 'plank')
        for k in range(4):
            a.ico(x - 0.27 + k * 0.18, y + 0.27, z, 0.12, top, sub=1)
    return a.finish(coll)


# --- Monde surréaliste ----------------------------------------------------------------------------


def r_mushroom(coll, name, cap, under, h, r, seed, glow='glowPink'):
    a = Asset(name)
    # pied légèrement courbe, en trois tronçons
    a.cyl(0, h * 0.18, 0, r * 0.2, h * 0.36, 'stemCream', segs=10, r2=r * 0.16)
    a.cyl(r * 0.05, h * 0.52, 0, r * 0.16, h * 0.34, 'stemCream', segs=10, r2=r * 0.14)
    a.cyl(r * 0.12, h * 0.82, 0, r * 0.14, h * 0.28, 'stemCream', segs=10, r2=r * 0.15)
    a.cyl(r * 0.08, h * 0.62, 0, r * 0.3, h * 0.04, 'stemCream', segs=12)  # anneau
    f = a.ico(r * 0.12, h * 0.96, 0, r, cap, sub=2, scale=(1, 0.55, 1))
    for v in verts_of(f):
        if v.co.z < h * 0.96:
            v.co.z = h * 0.96 - r * 0.05
    a.cyl(r * 0.12, h * 0.95, 0, r * 0.97, 0.12, under, segs=18)
    rnd = random.Random(seed)
    for k in range(9):
        ang = rnd.random() * math.tau
        el = 0.25 + rnd.random() * 0.9
        x = r * 0.12 + math.cos(ang) * math.cos(el) * r * 0.98
        z = math.sin(ang) * math.cos(el) * r * 0.98
        y = h * 0.96 + math.sin(el) * r * 0.55
        a.ico(x, y, z, r * (0.08 + rnd.random() * 0.07), 'dots' if k % 3 else glow, sub=1, scale=(1, 0.5, 1))
    return a.finish(coll)


def r_crystal(coll, name, body, tip, seed):
    a = Asset(name)
    rnd = random.Random(seed)
    for k in range(6):
        ang = rnd.random() * math.tau
        rr = 0.0 if k == 0 else 0.6 + rnd.random() * 1.0
        h = (5.5 if k == 0 else 2.0 + rnd.random() * 3.0)
        w = 0.55 if k == 0 else 0.25 + rnd.random() * 0.3
        x, z = math.cos(ang) * rr, math.sin(ang) * rr
        tilt = 0.0 if k == 0 else 0.35
        bx, bz = x + math.cos(ang) * tilt * h, z + math.sin(ang) * tilt * h
        f = a.cyl(x, h * 0.4, z, w, h * 0.8, body, segs=6, r2=w * 0.92)
        for v in verts_of(f):
            if v.co.z > h * 0.4:
                v.co.x += (bx - x) * 0.8
                v.co.y -= (bz - z) * 0.8
        a.cone(bx * 0.8 + x * 0.2, h * 0.8 + h * 0.12, bz * 0.8 + z * 0.2, w * 0.92, h * 0.24, tip, segs=6)
    a.ico(0, 0.1, 0, 1.6, 'lilacDark', sub=1, scale=(1, 0.3, 1), jitter=0.3, seed=seed + 1)
    return a.finish(coll)


def r_spiral(coll):
    """Arbre en spirale : tronc vrillé et boules de feuillage pastel."""
    a = Asset('r_spiral')
    n = 22
    for k in range(n):
        t = k / n
        ang = t * math.tau * 1.6
        r = 0.9 * (1 - t) + 0.2
        y = t * 9.0
        x, z = math.cos(ang) * r, math.sin(ang) * r
        a.box(x, y + 0.25, z, 0.55 * (1.2 - t * 0.6), 0.55, 0.55 * (1.2 - t * 0.6), 'spiral', ry=-ang)
    for i, (x, y, z, rr, role) in enumerate(((0, 9.6, 0, 1.6, 'leafPink'), (1.2, 8.8, 0.6, 1.0, 'leafLilac'),
                                              (-1.1, 9.0, -0.5, 1.1, 'leafPink'), (0.2, 10.8, 0.2, 0.9, 'leafLilac'))):
        a.ico(x, y, z, rr, role, sub=1, jitter=0.2, seed=150 + i)
    return a.finish(coll)


def r_lolly(coll):
    """Arbre-sucette : disque en spirale rose et blanc sur une tige."""
    a = Asset('r_lolly')
    a.cyl(0, 2.6, 0, 0.12, 5.2, 'candyWhite', segs=8)
    for k in range(9):
        a.cyl(0, 0.4 + k * 0.6, 0, 0.13, 0.18, 'candy', segs=8)
    R = 2.0
    for k in range(5):
        ri = R * k / 5
        ro = R * (k + 1) / 5
        ring = 'candy' if k % 2 == 0 else 'candyWhite'
        ring_xy(a, 6.8, (ri + ro) / 2, ro - ri, 0.5, ring, n=12)
    a.cyl(0, 6.8, 0, 0.2, 0.52, 'candy', segs=10, axis='z')
    return a.finish(coll)


def r_orb(coll):
    """Orbe flottant nacré, ceint d'un anneau d'or (le jeu le fait flotter)."""
    a = Asset('r_orb')
    a.ico(0, 0, 0, 1.6, 'pearl', sub=2)
    ring_xz(a, 0, 2.3, 0.18, 0.12, 'gold', n=28)
    return a.finish(coll)


def r_island(coll, name, seed, r=6.0):
    """Île flottante : rocher en pointe sous un plateau d'herbe, petit arbre."""
    a = Asset(name)
    rnd = random.Random(seed)
    pts = []
    for k in range(16):
        ang = k * math.tau / 16 + rnd.random() * 0.2
        rr = r * (0.85 + rnd.random() * 0.25)
        pts.append((math.cos(ang) * rr, 0.0, math.sin(ang) * rr))
        pts.append((math.cos(ang) * rr * 0.6, -r * (0.5 + rnd.random() * 0.3), math.sin(ang) * rr * 0.6))
    pts.append((0, -r * 1.6, 0))
    a.hull(pts, 'lilac')
    top = [(p[0] * 1.02, 0.35, p[2] * 1.02) for p in pts if p[1] == 0.0] + [(p[0] * 0.9, 0.0, p[2] * 0.9) for p in pts if p[1] == 0.0]
    a.hull(top, 'mint')
    a.cyl(0.8, 1.6, 0.4, 0.18, 3.0, 'spiral', segs=6)
    a.ico(0.8, 3.6, 0.4, 1.3, 'leafPink', sub=1, jitter=0.2, seed=seed + 3)
    a.ico(-2.0, 0.9, -1.5, 0.9, 'capAqua', sub=1, scale=(1, 0.6, 1))
    a.cyl(-2.0, 0.45, -1.5, 0.18, 0.9, 'stemCream', segs=6)
    return a.finish(coll)


def r_ring(coll):
    """Arche en anneau au-dessus de la route (rayon 10 m), socles de part et d'autre."""
    a = Asset('r_ring')
    ring_xy(a, 5.0, 10.0, 0.9, 1.2, 'gold', n=40, a0=-0.52, a1=math.pi + 0.52)
    ring_xy(a, 5.0, 9.45, 0.18, 0.5, 'glowCyan', n=40, a0=-0.4, a1=math.pi + 0.4)
    for s in (-1, 1):
        a.cyl(s * 8.7, 0.6, 0, 1.0, 1.6, 'obsidian', segs=8, r2=0.8)
        a.cyl(s * 8.7, 1.5, 0, 0.75, 0.2, 'gold', segs=8)
    a.ico(0, 15.4, 0, 0.8, 'glowPink', sub=1)
    return a.finish(coll)


def r_obelisk(coll):
    a = Asset('r_obelisk')
    a.cyl(0, 0, 0, 1.0, 7.0, 'obsidian', segs=4)
    a.cone(0, 4.3, 0, 1.0, 1.6, 'gold', segs=4)
    for k in range(4):
        y = -2.4 + k * 1.4
        a.box(0, y, 0, 2.06, 0.16, 0.5, 'glowViolet', ry=0.785)
    return a.finish(coll)


def r_cube(coll):
    a = Asset('r_cube')
    a.box(0, 0, 0, 3.0, 3.0, 3.0, 'teal')
    for s1 in (-1, 1):
        for s2 in (-1, 1):
            a.box(s1 * 1.5, 0, s2 * 1.5, 0.2, 3.2, 0.2, 'gold')
            a.box(s1 * 1.5, s2 * 1.5, 0, 0.2, 0.2, 3.2, 'gold')
            a.box(0, s1 * 1.5, s2 * 1.5, 3.2, 0.2, 0.2, 'gold')
    return a.finish(coll)


def r_flower(coll):
    """Fleur géante : tige, feuilles, corolle à huit pétales et cœur lumineux."""
    a = Asset('r_flower')
    a.cyl(0, 2.5, 0, 0.16, 5.0, 'mint', segs=8, r2=0.12)
    for s in (-1, 1):
        a.ico(s * 0.8, 1.6 + (s + 1) * 0.4, 0, 0.7, 'mint', sub=1, scale=(1.4, 0.2, 0.7))
    for k in range(8):
        ang = k * math.tau / 8
        x, z = math.cos(ang) * 1.1, math.sin(ang) * 1.1
        a.ico(x, 5.2, z, 0.9, 'capViolet' if k % 2 else 'leafLilac', sub=1, scale=(1.3, 0.22, 0.8) if abs(math.cos(ang)) > 0.7 else (0.8, 0.22, 1.3))
    a.ico(0, 5.35, 0, 0.6, 'glowGold', sub=1, scale=(1, 0.5, 1))
    return a.finish(coll)


def r_coral(coll):
    a = Asset('r_coral')
    rnd = random.Random(77)

    def branch(x, y, z, ang, tilt, L, r, depth):
        ex = x + math.cos(ang) * math.sin(tilt) * L
        ez = z + math.sin(ang) * math.sin(tilt) * L
        ey = y + math.cos(tilt) * L
        a.hexa([(x - r, y, z - r), (x + r, y, z - r), (x + r, y, z + r), (x - r, y, z + r),
                (ex - r * 0.7, ey, ez - r * 0.7), (ex + r * 0.7, ey, ez - r * 0.7), (ex + r * 0.7, ey, ez + r * 0.7), (ex - r * 0.7, ey, ez + r * 0.7)], 'coral')
        if depth == 0:
            a.ico(ex, ey, ez, r * 1.6, 'glowPink' if rnd.random() > 0.5 else 'peach', sub=1)
            return
        for k in range(2):
            branch(ex, ey, ez, ang + (k - 0.5) * 1.6 + rnd.random() * 0.4, min(1.1, tilt + 0.35), L * 0.72, r * 0.7, depth - 1)

    for k in range(3):
        branch(0, 0, 0, k * math.tau / 3, 0.25, 2.4, 0.3, 2)
    return a.finish(coll)


def r_chevron(coll):
    a = Asset('r_chevron')
    chevron_sign(a, 'obsidian', 'glowCyan', post='gold')
    return a.finish(coll)


def r_lamp(coll):
    a = Asset('r_lamp')
    a.cyl(0, 1.4, 0, 0.08, 2.8, 'gold', segs=6)
    ring_xz(a, 3.3, 0.55, 0.08, 0.08, 'gold', n=14)
    a.ico(0, 3.3, 0, 0.38, 'glowCyan', sub=1)
    return a.finish(coll)


def r_far(coll):
    a = Asset('r_far')
    a.cyl(0, 2.5, 0, 0.3, 5.0, 'spiral', segs=4)
    a.ico(0, 6.0, 0, 2.2, 'leafPink', sub=0)
    return a.finish(coll)


# --- Construction et export -----------------------------------------------------------------------

STAGES = {
    'neige': [
        lambda c: n_pine(c, 'n_pine_a', [(2.0, 2.0, 2.4), (3.3, 1.65, 2.2), (4.5, 1.3, 2.0), (5.6, 0.95, 1.8), (6.6, 0.6, 1.4)], 200),
        lambda c: n_pine(c, 'n_pine_b', [(1.7, 1.6, 2.0), (2.8, 1.25, 1.8), (3.8, 0.85, 1.6), (4.6, 0.5, 1.1)], 220, 1.0),
        n_pine_far,
        lambda c: n_rock(c, 'n_rock_a', 5, 1.4, 0.9, 1.1),
        lambda c: n_rock(c, 'n_rock_b', 9, 2.2, 1.6, 1.7),
        n_chalet, n_hut, n_pole, n_chevron, n_pylon, n_chair, n_snowman, n_fence, n_lantern, n_ice, n_drift,
    ],
    'automne': [
        lambda c: a_tree(c, 'a_maple', ['mapleRed', 'mapleDeep', 'leafOrange'], 300),
        lambda c: a_tree(c, 'a_oak', ['leafOrange', 'leafAmber', 'leafGold'], 320, height=1.1, wide=1.15),
        lambda c: a_tree(c, 'a_gold', ['leafGold', 'leafAmber', 'leafOlive'], 340, height=0.95),
        a_birch, a_pine,
        lambda c: a_tree_far(c, 'a_far_red', 'mapleRed'),
        lambda c: a_tree_far(c, 'a_far_gold', 'leafAmber'),
        a_bush, a_haybale, a_pumpkins, a_barn, a_silo, a_farmhouse, a_fence, a_wall, a_vines, a_cover, a_leaves,
        a_chevron, a_lamp, a_scarecrow, a_crates,
        lambda c: bw.rock(c, 'a_rock', 21, flat=0.6),
    ],
    'reve': [
        lambda c: r_mushroom(c, 'r_mushroom', 'capPink', 'capUnder', 12.0, 5.5, 400),
        lambda c: r_mushroom(c, 'r_mushroom_b', 'capAqua', 'lilacDark', 7.0, 3.2, 410, glow='glowCyan'),
        lambda c: r_mushroom(c, 'r_mushroom_c', 'capViolet', 'capUnder', 4.0, 2.0, 420, glow='glowViolet'),
        lambda c: r_crystal(c, 'r_crystal', 'crystal', 'glowCyan', 430),
        lambda c: r_crystal(c, 'r_crystal_pink', 'crystalPink', 'glowPink', 440),
        r_spiral, r_lolly, r_orb,
        lambda c: r_island(c, 'r_island', 450, 6.0),
        lambda c: r_island(c, 'r_island_b', 460, 10.0),
        r_ring, r_obelisk, r_cube, r_flower, r_coral, r_chevron, r_lamp, r_far,
        lambda c: rock_only(c, 'r_rock', 470),
    ],
}


def rock_only(coll, name, seed):
    a = Asset(name)
    rock_hull(a, seed, 1.3, 1.0, 1.1, 'lilac', n=16)
    return a.finish(coll)


def build_stage(stage):
    name = 'NEODRIFT_STAGE_' + stage.upper()
    coll = bpy.data.collections.get(name)
    if coll:
        for ob in list(coll.objects):
            bpy.data.objects.remove(ob, do_unlink=True)
    else:
        coll = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(coll)
    objs = [b(coll) for b in STAGES[stage]]
    for i, ob in enumerate(objs):
        ob.location = ((i % 8) * 30.0, (i // 8) * 30.0, 0.0)
    return coll


def export(coll, path):
    for ob in bpy.context.scene.objects:
        ob.select_set(False)
    for ob in coll.objects:
        ob.select_set(True)
        ob.location = (0, 0, 0)
    bpy.context.view_layer.objects.active = coll.objects[0]
    bpy.ops.export_scene.gltf(
        filepath=path, use_selection=True, use_active_scene=True, export_format='GLB', export_apply=True,
        export_yup=True, export_normals=False, export_texcoords=False, export_materials='EXPORT', export_extras=False,
    )


def render_preview(coll, path):
    """Planche de contrôle : tous les modèles du monde alignés, rendu Eevee."""
    objs = list(coll.objects)
    cols = 6
    for i, ob in enumerate(objs):
        ob.location = ((i % cols) * 16.0, -(i // cols) * 16.0, 0.0)
    scene = bpy.context.scene
    cam = bpy.data.objects.get('PreviewCam')
    if cam is None:
        cam = bpy.data.objects.new('PreviewCam', bpy.data.cameras.new('PreviewCam'))
        scene.collection.objects.link(cam)
    rows = (len(objs) + cols - 1) // cols
    cx, cy = (cols - 1) * 8.0, -(rows - 1) * 8.0
    cam.location = (cx, cy - 70, 55)
    cam.rotation_euler = (math.radians(52), 0, 0)
    cam.data.lens = 30
    scene.camera = cam
    sun = bpy.data.objects.get('PreviewSun')
    if sun is None:
        sun = bpy.data.objects.new('PreviewSun', bpy.data.lights.new('PreviewSun', 'SUN'))
        scene.collection.objects.link(sun)
    sun.data.energy = 3.5
    sun.rotation_euler = (math.radians(45), math.radians(10), math.radians(30))
    world = bpy.data.worlds.get('World') or bpy.data.worlds.new('World')
    scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (0.6, 0.65, 0.75, 1)
    bg.inputs['Strength'].default_value = 0.9
    try:
        scene.render.engine = 'BLENDER_EEVEE_NEXT'
    except TypeError:
        try:
            scene.render.engine = 'BLENDER_EEVEE'
        except TypeError:
            pass
    scene.render.resolution_x = 1400
    scene.render.resolution_y = 1000
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def report(coll):
    out = {}
    for ob in coll.objects:
        me = ob.data
        tris = sum(len(p.vertices) - 2 for p in me.polygons)
        xs = [v.co.x for v in me.vertices]
        ys = [v.co.y for v in me.vertices]
        zs = [v.co.z for v in me.vertices]
        out[ob.name] = dict(tris=tris, w=round(max(xs) - min(xs), 1), d=round(max(ys) - min(ys), 1), h=round(max(zs) - min(zs), 1), ymin=round(min(zs), 1))
    return out


if __name__ == '__main__' and '--' in sys.argv:
    args = sys.argv[sys.argv.index('--') + 1:]
    out = args[args.index('--out') + 1] if '--out' in args else 'public/models/stages'
    only = args[args.index('--only') + 1].split(',') if '--only' in args else list(STAGES)
    render = args[args.index('--render') + 1] if '--render' in args else None
    os.makedirs(out, exist_ok=True)
    for stage in only:
        coll = build_stage(stage)
        rep = report(coll)
        if render:
            os.makedirs(render, exist_ok=True)
            render_preview(coll, os.path.join(os.path.abspath(render), f'{stage}.png'))
        path = os.path.join(out, f'{stage}.glb')
        export(coll, path)
        print('STAGE', stage, os.path.getsize(path), 'octets', sum(v['tris'] for v in rep.values()), 'triangles')
        for k, v in rep.items():
            print('  ', k, v)
