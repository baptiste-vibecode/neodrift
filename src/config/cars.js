// Voitures de NeoDrift : style, statistiques sur 10, prix et paramètres physiques/visuels.
// Les stats (vitesse, accélération, adhérence, drift) sont converties en valeurs physiques
// dans src/vehicle/CarPhysics.js via la fonction statsToPhysics ci-dessous.

export const CARS = [
  {
    id: 'pulse',
    name: 'Pulse',
    style: 'Petite citadine nerveuse',
    stats: { speed: 4, accel: 5, grip: 6, drift: 5 },
    price: 0, // offerte
    drive: 'rwd',
    mass: 1020,
    body: { length: 3.7, width: 1.72, height: 1.42, wheelRadius: 0.31, wheelBase: 2.35, track: 1.48 },
    defaultPaint: 'p-orange',
  },
  {
    id: 'vandal',
    name: 'Vandal',
    style: 'Muscle car noire',
    stats: { speed: 6, accel: 6, grip: 4, drift: 8 },
    price: 1500,
    drive: 'rwd',
    mass: 1380,
    body: { length: 4.7, width: 1.92, height: 1.3, wheelRadius: 0.35, wheelBase: 2.85, track: 1.62 },
    defaultPaint: 'p-nuit',
  },
  {
    id: 'titan',
    name: 'Titan',
    style: '4×4 tout-terrain',
    stats: { speed: 5, accel: 5, grip: 8, drift: 3 },
    price: 2500,
    drive: 'awd',
    mass: 1650,
    body: { length: 4.35, width: 1.98, height: 1.85, wheelRadius: 0.43, wheelBase: 2.65, track: 1.7 },
    defaultPaint: 'p-vert',
  },
  {
    id: 'kaze',
    name: 'Kaze',
    style: 'Coupé japonais léger',
    stats: { speed: 7, accel: 7, grip: 6, drift: 9 },
    price: 4000,
    drive: 'rwd',
    mass: 1180,
    body: { length: 4.3, width: 1.76, height: 1.28, wheelRadius: 0.33, wheelBase: 2.5, track: 1.5 },
    defaultPaint: 'p-blanc',
  },
  {
    id: 'nova',
    name: 'Nova GT',
    style: 'Supercar',
    stats: { speed: 9, accel: 9, grip: 7, drift: 6 },
    price: 10000,
    drive: 'awd',
    mass: 1420,
    body: { length: 4.55, width: 2.0, height: 1.14, wheelRadius: 0.35, wheelBase: 2.7, track: 1.7 },
    defaultPaint: 'p-jaune',
  },
];

/** Plafond de chaque stat après améliorations. */
export const STAT_MAX = 10;

/**
 * Conversion des stats (sur 10) en grandeurs physiques.
 * Modifier ces coefficients change la conduite de toutes les voitures.
 */
export const STAT_TUNING = {
  topSpeedBase: 27, // m/s pour une stat vitesse de 0
  topSpeedPerPoint: 4.1, // m/s par point (stat 4 ≈ 156 km/h, stat 9 ≈ 230 km/h)
  accelBase: 3.4, // m/s² d'accélération de départ pour une stat de 0
  accelPerPoint: 0.72,
  gripBase: 1.02, // coefficient de frottement latéral
  gripPerPoint: 0.075,
  // Drift : stabilité (assistance d'angle), adhérence arrière en glisse, perte de vitesse
  driftRearGripHigh: 0.62, // adhérence arrière en drift pour une stat faible (glisse courte)
  driftRearGripLow: 0.4, // adhérence arrière en drift pour une stat de 10 (glisse longue)
  driftAssistBase: 0.35,
  driftAssistPerPoint: 0.075,
  driftSpeedKeepBase: 0.25,
  driftSpeedKeepPerPoint: 0.06,
};

export function getCar(id) {
  return CARS.find((c) => c.id === id) ?? CARS[0];
}

/** Grandeurs physiques à partir des stats effectives (améliorations comprises). */
export function statsToPhysics(stats) {
  const t = STAT_TUNING;
  const drift01 = Math.min(stats.drift, STAT_MAX) / STAT_MAX;
  return {
    topSpeed: t.topSpeedBase + stats.speed * t.topSpeedPerPoint,
    accel: t.accelBase + stats.accel * t.accelPerPoint,
    grip: t.gripBase + stats.grip * t.gripPerPoint,
    driftRearGrip: t.driftRearGripHigh + (t.driftRearGripLow - t.driftRearGripHigh) * drift01,
    driftAssist: t.driftAssistBase + stats.drift * t.driftAssistPerPoint,
    driftSpeedKeep: t.driftSpeedKeepBase + stats.drift * t.driftSpeedKeepPerPoint,
  };
}
