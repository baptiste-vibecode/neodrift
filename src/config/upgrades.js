// Améliorations : achetées pour chaque voiture, 3 niveaux chacune.
// `stat` indique la statistique augmentée (barres du garage), `perLevel` le gain par niveau.

export const UPGRADES = [
  {
    id: 'engine',
    name: 'Moteur',
    effect: 'Vitesse max',
    stat: 'speed',
    perLevel: 0.5,
    prices: [300, 700, 1500],
  },
  {
    id: 'turbo',
    name: 'Turbo',
    effect: 'Accélération',
    stat: 'accel',
    perLevel: 0.5,
    prices: [300, 700, 1500],
  },
  {
    id: 'tires',
    name: 'Pneus',
    effect: 'Adhérence',
    stat: 'grip',
    perLevel: 0.5,
    prices: [250, 600, 1200],
  },
  {
    id: 'driftKit',
    name: 'Kit drift',
    effect: 'Drift plus long et plus stable',
    stat: 'drift',
    perLevel: 0.6,
    prices: [250, 600, 1200],
  },
  {
    id: 'suspension',
    name: 'Suspension',
    effect: 'Tenue sur relief et en montagne',
    stat: null, // n'agit pas sur une stat affichée : raideur, amortissement, anti-roulis
    perLevel: 1,
    prices: [200, 500, 1000],
  },
];

export const UPGRADE_MAX_LEVEL = 3;

/** Effet physique de la suspension par niveau (multiplicateurs). */
export const SUSPENSION_LEVELS = [
  { stiffness: 1.0, damping: 1.0, antiRoll: 1.0, slopeGrip: 1.0 },
  { stiffness: 1.08, damping: 1.15, antiRoll: 1.2, slopeGrip: 1.05 },
  { stiffness: 1.16, damping: 1.3, antiRoll: 1.4, slopeGrip: 1.1 },
  { stiffness: 1.25, damping: 1.45, antiRoll: 1.6, slopeGrip: 1.15 },
];

export function getUpgrade(id) {
  return UPGRADES.find((u) => u.id === id);
}
