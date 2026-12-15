// Courses contre la montre : noms, médailles et limites anti-triche.
// Ce fichier est pur (aucune dépendance au navigateur) : il est aussi lu par le serveur
// (functions/api/scores.js) pour vérifier les temps envoyés.

export const RACES = {
  col: {
    id: 'col',
    name: 'Sprint du Col',
    kind: 'Point à point en montée, 2 km',
    laps: 1,
    // Temps cibles des médailles en millisecondes (réglables)
    medals: { gold: 82000, silver: 92000, bronze: 105000 },
    // Le serveur refuse tout temps plus court (bien en dessous du meilleur temps possible)
    minTimeMs: 48000, // meilleur temps du bot (Nova GT améliorée au maximum) : 1:05
  },
  lac: {
    id: 'lac',
    name: 'Circuit du Lac',
    kind: 'Circuit de 3 tours, 4,1 km',
    laps: 3,
    medals: { gold: 140000, silver: 155000, bronze: 172000 },
    minTimeMs: 84000, // meilleur temps du bot (Nova GT améliorée au maximum) : 1:52
  },
  // --- Mondes hors map (un seul passage) ---------------------------------------------------
  neige: {
    id: 'neige',
    name: 'Descente des Glaciers',
    kind: 'Monde de neige · point à point, 2,8 km',
    world: 'Neige',
    laps: 1,
    medals: { gold: 100000, silver: 112000, bronze: 128000 },
    minTimeMs: 58000, // bot : Pulse 1:29-1:34, Furia améliorée 1:18
  },
  automne: {
    id: 'automne',
    name: 'Route des Érables',
    kind: 'Monde d’automne · point à point, 2,2 km',
    world: 'Automne',
    laps: 1,
    medals: { gold: 69000, silver: 77000, bronze: 88000 },
    minTimeMs: 38000, // bot : Pulse 1:04, Furia améliorée 0:50
  },
  reve: {
    id: 'reve',
    name: 'Songe Céleste',
    kind: 'Monde surréaliste · point à point, 2,3 km',
    world: 'Rêve',
    laps: 1,
    medals: { gold: 68500, silver: 77000, bronze: 88000 },
    minTimeMs: 37500, // bot : Pulse 1:04, Furia améliorée 0:50
  },
};

export const RACE_IDS = Object.keys(RACES);

/** Vitesse maximale physiquement atteignable (m/s), utilisée pour vérifier les temps de passage. */
export const MAX_POSSIBLE_SPEED = 72;

/** Médaille obtenue pour un temps donné (ou null). */
export function medalFor(raceId, timeMs) {
  const m = RACES[raceId]?.medals;
  if (!m) return null;
  if (timeMs <= m.gold) return 'gold';
  if (timeMs <= m.silver) return 'silver';
  if (timeMs <= m.bronze) return 'bronze';
  return null;
}

export const MEDAL_LABELS = { gold: 'Or', silver: 'Argent', bronze: 'Bronze' };
