// Sprint du Col : point à point, en montée. Départ en haut du village, route du nord,
// court tronçon de voie rapide, puis les lacets du col jusqu'au belvédère.
// 2 km au total, 136 m de dénivelé, pente maximale 13 %.
// Les positions sont des abscisses curvilignes (mètres) le long du parcours (routes mises bout à bout).
// Fichier pur : aussi lu par le serveur pour vérifier la cohérence des temps de passage.

export const COL_TRACK = {
  id: 'col',
  closed: false,
  laps: 1,
  segments: [
    { road: 'route-nord' }, // du village vers le nord
    { road: 'voie', from: [-150, -218], to: [20, -229] }, // voie rapide vers l'est
    { road: 'col' }, // les lacets
  ],
  start: 30, // ligne de départ
  gridBack: 9, // la voiture démarre arrêtée 9 m derrière la ligne
  checkpoints: [300, 560, 830, 1075, 1320, 1550, 1795],
  finish: 2052, // arrivée au belvédère
  entry: { label: 'Sprint du Col', offset: -24 }, // marqueur de l'entrée sur la map (avant le départ)
};
