// Réglages généraux de NeoDrift : monde, physique, caméra, qualité graphique.
// Toutes les valeurs « de réglage » du jeu sont regroupées ici pour être modifiées sans toucher au code.

/** Palette officielle du jeu (cahier des charges). */
export const PALETTE = {
  orange: '#F26B3A',
  rose: '#F2A07B',
  jaune: '#F5D94A',
  vert: '#6BA368',
  roche: '#7A7A80',
  sable: '#C9A36B',
  nuit: '#111111',
};

/** Dimensions et constantes du monde. Repère : x vers l'est, z vers le sud, y vers le haut. */
export const WORLD = {
  size: 2000, // côté de la map en mètres (de -1000 à +1000)
  cellSize: 5, // résolution du relief physique et visuel (mètres)
  waterLevel: 3, // hauteur de l'eau du lac
  killDepth: -30, // en dessous, la voiture est replacée
  spawn: { x: -345, z: 330, dx: 1, dz: 0 }, // rue principale, devant le garage, tourné vers l'est
  seed: 20261213, // graine fixe : la map est identique pour tout le monde
};

/** Physique générale. */
export const PHYSICS = {
  gravity: -9.81,
  fixedStep: 1 / 60, // pas de simulation fixe
  maxSubSteps: 5, // évite la « spirale de la mort » après un onglet en arrière-plan
  maxClimbAngleDeg: 35, // au-delà, la voiture glisse au lieu de grimper
  flipRecoverDelay: 2, // secondes avant la remise sur roues automatique
  crashSpeedThreshold: 6, // m/s de vitesse perdue contre un obstacle pour compter un choc
};

/** Adhérence et résistance selon la surface. */
export const SURFACES = {
  road: { grip: 1.0, drag: 0.0, dust: false, name: 'Route' },
  grass: { grip: 0.74, drag: 0.55, dust: true, name: 'Herbe' },
  sand: { grip: 0.64, drag: 0.9, dust: true, name: 'Sable' },
  rock: { grip: 0.82, drag: 0.35, dust: true, name: 'Roche' },
  snow: { grip: 0.58, drag: 0.6, dust: true, name: 'Neige' },
  ice: { grip: 0.4, drag: 0.04, dust: false, name: 'Glace' },
};

/** Caméra de poursuite et vue capot. */
export const CAMERA = {
  chase: {
    distance: 7.2, // distance derrière la voiture à l'arrêt
    distanceAtSpeed: 9.4, // distance à vitesse maximale
    height: 2.6,
    lookAhead: 4.5, // regarde un peu devant la voiture
    followRate: 7.5, // vitesse de rattrapage (exponentielle, indépendante des FPS)
    yawRate: 5.0, // retard de rotation (léger retard demandé)
    fov: 62,
    fovAtSpeed: 78, // la caméra « s'élargit » avec la vitesse
  },
  hood: {
    fov: 74,
    fovAtSpeed: 86,
  },
};

/**
 * Préréglages de qualité graphique. Le jeu choisit automatiquement au premier lancement,
 * le joueur peut changer dans les options.
 */
export const QUALITY = {
  low: {
    tuftDensity: 0.35, // touffes d'herbe le long des routes (part de la densité maximale)
    label: 'Basse',
    pixelRatio: 1,
    shadows: false,
    shadowMapSize: 0,
    shadowRange: 0,
    fogNear: 140,
    fogFar: 520,
    viewDistance: 560,
    terrainLodDistances: [0, 220, 420],
    propDensity: 0.55,
    propNearDistance: 120,
    propFarDistance: 420,
    particles: 160,
    skidSegments: 600,
    speedBlur: false,
    antialias: false,
    postFX: false, // rendu direct : pas de HDR ni de bloom
  },
  medium: {
    tuftDensity: 0.7, // touffes d'herbe le long des routes (part de la densité maximale)
    label: 'Moyenne',
    pixelRatio: 1.5,
    shadows: true,
    shadowMapSize: 1024,
    shadowRange: 45,
    fogNear: 180,
    fogFar: 680,
    viewDistance: 720,
    terrainLodDistances: [0, 300, 560],
    propDensity: 0.8,
    propNearDistance: 170,
    propFarDistance: 560,
    particles: 280,
    skidSegments: 1200,
    speedBlur: true,
    antialias: true,
    postFX: true, // HDR + bloom + étalonnage
  },
  high: {
    tuftDensity: 1, // touffes d'herbe le long des routes (part de la densité maximale)
    label: 'Haute',
    pixelRatio: 2,
    shadows: true,
    shadowMapSize: 2048,
    shadowRange: 65,
    fogNear: 220,
    fogFar: 820,
    viewDistance: 880,
    terrainLodDistances: [0, 380, 700],
    propDensity: 1,
    propNearDistance: 230,
    propFarDistance: 720,
    particles: 420,
    skidSegments: 2000,
    speedBlur: true,
    antialias: true,
    postFX: true,
  },
};

/**
 * Rendu : tone mapping, exposition, bloom et étalonnage (qualités moyenne et haute).
 * Le bloom ne prend que ce qui dépasse `threshold` en HDR : feux, phares, NeoCoins, soleil.
 */
// Habillage des routes (world/RoadDressing.js)
export const ROAD_DRESSING = {
  seed: 7321,
  curbRadius: 55, // m : rayon de virage sous lequel on pose des vibreurs et des chevrons
  curbWidth: 0.9, // m
  curbHeight: 0.05, // m : relief visuel du vibreur
  postSpacing: 30, // m entre deux balises
  tuftChance: 0.75, // probabilité d'une touffe par échantillon de route (tous les 2 m)
  tuftBand: 6, // m : largeur de la bande plantée au-delà de l'accotement
  flowerShare: 0.22, // part des touffes qui sont des fleurs
};

export const RENDER = {
  toneMapping: 'neutral', // 'neutral' (garde les couleurs vives) | 'aces' | 'agx'
  exposure: 1.0,
  bloom: { strength: 0.55, radius: 0.55, threshold: 1.05 },
  grade: { lift: '#05070b', gain: '#fffaf2', saturation: 1.0 },
  vignette: 0.16,
};

/** Options par défaut (réglables dans le menu Options). */
/** Qualité automatique : en dessous de minFps de moyenne sur `window` secondes, on baisse d'un cran. */
export const QUALITY_AUTO = {
  minFps: 42,
  window: 6, // s de mesure
  warmup: 8, // s d'attente après un changement (chargements, compilation des matériaux)
};

/** Vue caméra des menus : survol de la voiture (accueil) et showroom du garage. */
export const MENU_CAMERA = {
  home: { radius: 10.5, height: 3.4, speed: 0.07, lookUp: 1.1 },
  // shift : décalage latéral du point visé (m) pour laisser la place au panneau de droite
  showroom: { radius: 8.6, height: 2.2, speed: 0.22, lookUp: 0.6, shift: 1.5 },
};

export const DEFAULT_OPTIONS = {
  quality: 'medium',
  qualityAuto: true,
  musicVolume: 0.55,
  sfxVolume: 0.8,
  camera: 'chase', // 'chase' ou 'hood'
  ghost: true, // fantôme du meilleur temps
  // téléphone et tablette
  steering: 'stick', // 'stick' (joystick) | 'buttons' (flèches) | 'tilt' (inclinaison)
  autoThrottle: false, // accélération automatique
  touchSize: 'm', // taille des boutons : 's' | 'm' | 'l'
  haptics: true, // vibrations
  fullscreen: true, // plein écran et paysage au lancement d'une partie
};

/** Son : voix du moteur de chaque voiture et musique (tout est synthétisé en direct). */
export const AUDIO = {
  // pitch : hauteur du moteur ; rough : grain (0 = lisse, 1 = rauque) ; sub : graves
  engines: {
    pulse: { pitch: 1.25, rough: 0.25, sub: 0.25 },
    vandal: { pitch: 0.72, rough: 0.85, sub: 0.7 },
    titan: { pitch: 0.8, rough: 0.6, sub: 0.6 },
    kaze: { pitch: 1.12, rough: 0.45, sub: 0.35 },
    raiden: { pitch: 0.98, rough: 0.7, sub: 0.45 },
    falke: { pitch: 0.9, rough: 0.5, sub: 0.55 },
    nova: { pitch: 0.95, rough: 0.35, sub: 0.5 },
    ronin: { pitch: 0.86, rough: 0.42, sub: 0.6 },
    furia: { pitch: 1.05, rough: 0.3, sub: 0.55 },
  },
  engineVolume: 0.32,
  squealVolume: 0.32,
  windVolume: 0.18,
  musicBpm: 88,
  musicLevel: 0.42,
};

/** Adresse de l'API du classement (même domaine sur Cloudflare Pages). */
export const API = {
  scoresUrl: '/api/scores',
  retryIntervalMs: 60000, // renvoi des temps en attente quand le serveur ne répondait pas
  timeoutMs: 6000,
};
