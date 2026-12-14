// Circuit du Lac : 3 tours de la route qui fait le tour du lac (1,36 km par tour),
// deux ponts sur les baies, enchaînements de courbes propices au drift.
// Les positions sont des abscisses curvilignes (mètres) le long de la route « lac ».
// Fichier pur : aussi lu par le serveur pour vérifier la cohérence des temps de passage.

export const LAC_TRACK = {
  id: 'lac',
  closed: true,
  laps: 3,
  segments: [{ road: 'lac' }],
  start: 708, // ligne de départ et d'arrivée (rive ouest, près de la route de la station)
  gridBack: 9,
  // points de passage de chaque tour (la ligne de départ fait office de fin de tour)
  checkpoints: [934, 1160, 28, 254, 480],
  entry: { label: 'Circuit du Lac', offset: -24 },
};
