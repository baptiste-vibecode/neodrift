// Description des modèles du décor des mondes de course (public/models/stages/<monde>.glb,
// construits par tools/blender/build_stages.py) : volumes de collision, modèle lointain, catégorie.
// Module pur (sans Three.js).
//
// col : volumes de collision en repère local (mis à l'échelle de l'instance)
//   ['cyl', cx, cz, rayon, hauteur]   ['box', cx, cz, hx, hy, hz]
// far : modèle simplifié affiché au loin (arbres) ; sans « far », le modèle disparaît au-delà
//       de la distance « proche », sauf les grands éléments (big) visibles jusqu'à l'horizon.
// small : petit mobilier, affiché seulement de près.

const tree = (r, h, far) => ({ col: [['cyl', 0, 0, r, h]], far });

export const STAGE_KIT = {
  // --- neige
  n_pine_a: tree(0.4, 4, 'n_pine_far'),
  n_pine_b: tree(0.35, 3.5, 'n_pine_far'),
  n_pine_far: {},
  n_rock_a: { col: [['cyl', 0, 0, 1.2, 2]] },
  n_rock_b: { col: [['cyl', 0, 0, 1.9, 3.2]] },
  n_chalet: { big: true, col: [['box', 0, 0.4, 5.3, 5, 5.3]] },
  n_hut: { big: true, col: [['box', 0, 0, 3.2, 3, 2.8]] },
  n_pole: { small: true },
  n_chevron: { small: true },
  n_pylon: { big: true, col: [['cyl', 0, 0, 0.9, 12]] },
  n_chair: { big: true },
  n_snowman: { small: true, col: [['cyl', 0, 0, 0.6, 2]] },
  n_fence: { small: true, col: [['box', 0, 0.1, 3.1, 0.7, 0.2]] },
  n_lantern: { small: true },
  n_ice: { col: [['cyl', 0, 0, 0.9, 2]] },
  n_drift: { small: true },
  // --- automne
  a_maple: tree(0.4, 4, 'a_far_red'),
  a_oak: tree(0.45, 4, 'a_far_gold'),
  a_gold: tree(0.4, 4, 'a_far_gold'),
  a_birch: tree(0.22, 4, 'a_far_gold'),
  a_pine: tree(0.3, 4, 'a_far_gold'),
  a_far_red: {},
  a_far_gold: {},
  a_bush: { small: true },
  a_haybale: { small: true, col: [['box', 0, 0, 0.7, 0.75, 0.75]] },
  a_pumpkins: { small: true },
  a_barn: { big: true, col: [['box', 0, 0, 6.1, 5, 8.1]] },
  a_silo: { big: true, col: [['cyl', 0, 0, 2.5, 13]] },
  a_farmhouse: { big: true, col: [['box', 0, 0, 5.6, 5, 4.2]] },
  a_fence: { small: true, col: [['box', 0, 0, 3.05, 0.6, 0.12]] },
  a_wall: { small: true, col: [['box', 0, 0, 3.05, 0.6, 0.4]] },
  a_vines: { small: true },
  a_cover: { big: true },
  a_leaves: { small: true },
  a_chevron: { small: true },
  a_lamp: { small: true },
  a_scarecrow: { small: true },
  a_crates: { small: true },
  a_rock: { col: [['cyl', 0, 0, 1, 1.2]] },
  // --- rêve
  r_mushroom: { big: true, col: [['cyl', 0, 0, 1.2, 12]] },
  r_mushroom_b: { big: true, col: [['cyl', 0, 0, 0.7, 7]] },
  r_mushroom_c: { col: [['cyl', 0, 0, 0.45, 4]] },
  r_crystal: { col: [['cyl', 0, 0, 1.3, 5]] },
  r_crystal_pink: { col: [['cyl', 0, 0, 1.3, 5]] },
  r_spiral: { col: [['cyl', 0, 0, 0.9, 9]], far: 'r_far' },
  r_lolly: { col: [['cyl', 0, 0, 0.25, 6]], far: 'r_far' },
  r_orb: { big: true },
  r_island: { big: true },
  r_island_b: { big: true },
  r_ring: { big: true, col: [['cyl', -8.7, 0, 1.0, 2], ['cyl', 8.7, 0, 1.0, 2]] },
  r_obelisk: { big: true },
  r_cube: { big: true },
  r_flower: { col: [['cyl', 0, 0, 0.25, 5]] },
  r_coral: { col: [['cyl', 0, 0, 0.6, 3]] },
  r_chevron: { small: true },
  r_lamp: { small: true },
  r_far: {},
  r_rock: { col: [['cyl', 0, 0, 1, 1.3]] },
};
