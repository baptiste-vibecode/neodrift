// Courses des mondes hors map : un seul passage, du départ à l'arrivée (pas de tours).
// Les positions sont des abscisses curvilignes (mètres) le long de la route du monde.
// Fichier pur : aussi lu par le serveur pour vérifier la cohérence des temps de passage.

/** Descente des Glaciers : 2,8 km, 200 m de dénivelé négatif, deux épingles, lac gelé. */
export const NEIGE_TRACK = {
  id: 'neige',
  stage: 'neige',
  closed: false,
  laps: 1,
  segments: [{ road: 'stage-neige' }],
  start: 34,
  gridBack: 9,
  checkpoints: [330, 640, 950, 1250, 1560, 1880, 2180, 2480],
  finish: 2795,
};

/** Route des Érables : 2,2 km, forêt, deux ponts sur la rivière, vignes et ferme. */
export const AUTOMNE_TRACK = {
  id: 'automne',
  stage: 'automne',
  closed: false,
  laps: 1,
  segments: [{ road: 'stage-automne' }],
  start: 34,
  gridBack: 9,
  checkpoints: [300, 560, 820, 1080, 1340, 1600, 1860],
  finish: 2162,
};

/** Songe Céleste : 2,3 km d'îles flottantes reliées par des ponts au-dessus des nuages. */
export const REVE_TRACK = {
  id: 'reve',
  stage: 'reve',
  closed: false,
  laps: 1,
  segments: [{ road: 'stage-reve' }],
  start: 36,
  gridBack: 9,
  checkpoints: [300, 570, 840, 1110, 1380, 1650, 1920],
  finish: 2240,
};
