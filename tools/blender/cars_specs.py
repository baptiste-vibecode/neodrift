# Fiches des voitures de NeoDrift : cotes, profils (caisse, habitacle), vitrage et détails.
# Stations : (u, zb, zt, w, zs, tb, tt, n) — u de 0 (avant) à 1 (arrière) ; zb/zt : bas/haut en mètres ;
# w : largeur totale ; zs : hauteur relative de l'épaule ; tb/tt : largeur relative en bas/en haut ;
# n : rondeur de la section. Les coordonnées des détails sont en mètres (x vers la droite, z depuis
# le sol, y vers l'avant ; c.front / c.rear = nez / arrière de la caisse).

import math

SPECS = {}


# =============================================================================================
# Falke CS : coupé sport allemand (esprit M4) — long capot, grande calandre, quatre sorties
# =============================================================================================

def falke(c, K):
    F, R = c.front, c.rear
    # Calandre double haute, cadre chromé, lames horizontales
    g = [(0.035, 0.31), (0.25, 0.31), (0.29, 0.36), (0.30, 0.58), (0.27, 0.645), (0.06, 0.65), (0.035, 0.61)]
    c.front_pair('grille', g, 'trim', offset=0.004)
    c.pair_strip('grille_frame', [(x, F + 0.4, z) for (x, z) in g], 0.022, (0, -1, 0), 'chrome', [c.Tb], closed=True, offset=0.008)
    for z in (0.37, 0.43, 0.49, 0.55, 0.61):
        c.pair_strip('grille_slat', [(0.05, F + 0.4, z), (0.285, F + 0.4, z)], 0.016, (0, -1, 0), 'lamp', [c.Tb], offset=0.009)
    # Optiques fines, deux signatures en L
    hl = [(0.38, 0.555), (0.78, 0.585), (0.87, 0.64), (0.86, 0.685), (0.45, 0.675), (0.36, 0.615)]
    D = (-0.28, -1, -0.3)
    c.front_pair('headlight', hl, 'lamp', D=D, offset=0.006)
    c.pair_strip('drl', [(0.46, F + 0.4, 0.66), (0.80, F + 0.4, 0.665), (0.845, F + 0.4, 0.625)], 0.02, D, 'light_head', [c.Tb], offset=0.011)
    c.pair_strip('drl', [(0.47, F + 0.4, 0.605), (0.74, F + 0.4, 0.615), (0.77, F + 0.4, 0.585)], 0.016, D, 'light_head', [c.Tb], offset=0.011)
    c.pair('projector', [(x, F + 0.4, z) for (x, z) in K.ellipse2(0.62, 0.632, 0.028, 0.022)], D, 'light_head', offset=0.012, rings=2)
    # Bouclier : grandes prises d'air latérales à lames, prise centrale, lame de carbone
    side_in = [(0.50, 0.215), (0.82, 0.235), (0.86, 0.40), (0.72, 0.47), (0.52, 0.40)]
    c.front_pair('intake', side_in, 'trim', D=(-0.25, -1, 0), offset=0.004)
    for x in (0.6, 0.69, 0.78):
        c.pair_strip('intake_fin', [(x, F + 0.4, 0.23), (x + 0.02, F + 0.4, 0.43)], 0.015, (-0.25, -1, 0), 'carbon', [c.Tb], offset=0.009)
    c.front_one('intake_mid', K.rect(-0.38, 0.38, 0.19, 0.29, 0.04), 'trim', offset=0.004)
    K.box('splitter', (c.W * 0.9, 0.22, 0.03), (0, F - 0.06, 0.15), 'carbon', c.coll, bevel=0.012)
    # Flancs : ouïes derrière les roues avant, joints de portes, poignées, bas de caisse carbone
    y0 = c.wb / 2 - c.wr - 0.17
    c.side('gill', [(y0, 0.50), (y0 - 0.2, 0.50), (y0 - 0.2, 0.575), (y0 + 0.02, 0.62)], 'trim', offset=0.005)
    c.side_strip('gill_bar', [(y0 - 0.01, 0.56), (y0 - 0.19, 0.545)], 0.018, 'chrome', offset=0.01)
    door_front = c.win[0] + 0.02
    K.door_line(c, door_front, 0.24, 0.95, -0.12)
    K.door_line(c, -0.72, 0.24, 0.98, 0.04)
    K.handle(c, -0.52, 0.86)
    K.skirt(c, 0.15, mat='carbon')
    K.mirrors(c, c.win[0] - 0.12, 1.02, 'carbon')
    # Arrière : feux effilés qui contournent les ailes, diffuseur, quatre sorties, becquet carbone
    tl = [(0.40, 0.80), (0.86, 0.80), (0.92, 0.87), (0.88, 0.93), (0.50, 0.925), (0.38, 0.87)]
    DR = (-0.32, 1, -0.2)
    c.rear_pair('taillight', tl, 'light_tail', D=DR, offset=0.006)
    c.pair_strip('tail_line', [(0.48, R - 0.4, 0.86), (0.84, R - 0.4, 0.86), (0.89, R - 0.4, 0.9)], 0.014, DR, 'lamp', [c.Tb], offset=0.011)
    K.plate(c, False, 0.6)
    c.rear_one('rear_lower', K.rect(-0.86, 0.86, 0.17, 0.40, 0.08), 'trim', offset=0.004)
    c.rear_pair('reflector', K.rect(0.66, 0.82, 0.43, 0.46, 0.012), 'light_tail', offset=0.008, rings=2)
    K.strip('trunk_gap', [(-0.72, R - 0.4, 0.74), (0.72, R - 0.4, 0.74)], 0.008, (0, 1, 0), 'trim', [c.Tb], c.coll, offset=0.004)
    c.rear_one('diffuser', K.rect(-0.62, 0.62, 0.18, 0.34, 0.05), 'carbon', offset=0.006)
    for x in (-0.25, 0, 0.25):
        K.box('diff_fin', (0.02, 0.3, 0.12), (x, R + 0.1, 0.22), 'carbon', c.coll)
    for sx in (-1, 1):
        for dx in (0.0, 0.13):
            K.exhaust(c, sx * (0.38 + dx), 0.255, 0.046, y=R + 0.05)
    deck = c.surf_z(0, R + 0.2)
    K.wing('lip', 1.32, 0.16, 0.05, (0, R + 0.18, deck + 0.015), 8, 'carbon', c.coll)
    K.ellipsoid('antenna', (0.06, 0.2, 0.06), (0, -1.15, c.pc.at(0.72)['zt'] + 0.01), 'carbon', c.coll, n=2.2)


SPECS['falke'] = dict(
    L=4.79, W=1.9, H=1.39, wr=0.345, wb=2.86, shift=-0.1, sill=0.2,
    preview=(0.92, 0.72, 0.08),
    body=[
        (0.000, 0.30, 0.66, 1.60, 0.62, 0.94, 0.90, 3.4),
        (0.012, 0.16, 0.72, 1.82, 0.70, 0.90, 0.90, 4.6),
        (0.050, 0.13, 0.77, 1.88, 0.74, 0.88, 0.90, 5.2),
        (0.180, 0.15, 0.84, 1.90, 0.76, 0.88, 0.90, 5.6),
        (0.360, 0.16, 0.91, 1.85, 0.78, 0.88, 0.92, 5.6),
        (0.550, 0.16, 0.92, 1.84, 0.78, 0.88, 0.92, 5.6),
        (0.780, 0.16, 0.96, 1.92, 0.78, 0.88, 0.92, 5.6),
        (0.940, 0.18, 0.99, 1.88, 0.76, 0.90, 0.90, 5.2),
        (0.988, 0.24, 0.98, 1.80, 0.72, 0.92, 0.88, 4.4),
        (1.000, 0.32, 0.94, 1.62, 0.66, 0.94, 0.88, 3.4),
    ],
    cabin=[
        (0.330, 0.76, 0.93, 1.56, 0.0, 1.0, 0.90, 3.0),
        (0.470, 0.76, 1.36, 1.46, 0.0, 1.0, 0.78, 3.2),
        (0.620, 0.76, 1.39, 1.44, 0.0, 1.0, 0.76, 3.2),
        (0.745, 0.76, 1.33, 1.44, 0.0, 1.0, 0.78, 3.2),
        (0.880, 0.76, 1.02, 1.54, 0.0, 1.0, 0.90, 3.0),
        (0.900, 0.76, 0.98, 1.54, 0.0, 1.0, 0.90, 3.0),
    ],
    roof='carbon',
    glass=dict(ws=(0.30, 0.462, 50, 7), rw=(0.755, 0.90, 44, 7), roof_half=62, rail=0.07, belt=0.025,
               bpillar=(-0.66, 0.06, 0.05), cuts=[((-1.62, 0.9), (-1.2, 1.4), -1)]),
    details=falke,
)


from cars_more import register  # noqa: E402

register(SPECS)
