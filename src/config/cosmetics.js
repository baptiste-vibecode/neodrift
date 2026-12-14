// Cosmétiques : sans effet sur la conduite. Achetés une fois, utilisables sur toutes les voitures.

/** Peintures. `finish` : 'gloss' (brillant), 'matte', 'chrome', 'neon'. */
export const PAINTS = [
  { id: 'p-orange', name: 'Orange couchant', color: '#F26B3A', finish: 'gloss', price: 200 },
  { id: 'p-rose', name: 'Rose poudré', color: '#F2A07B', finish: 'gloss', price: 200 },
  { id: 'p-jaune', name: 'Jaune soleil', color: '#F5D94A', finish: 'gloss', price: 200 },
  { id: 'p-vert', name: 'Vert colline', color: '#6BA368', finish: 'gloss', price: 200 },
  { id: 'p-nuit', name: 'Noir nuit', color: '#1A1A1E', finish: 'gloss', price: 200 },
  { id: 'p-blanc', name: 'Blanc craie', color: '#EDEAE4', finish: 'gloss', price: 200 },
  { id: 'p-bleu', name: 'Bleu lac', color: '#3D78C2', finish: 'gloss', price: 200 },
  { id: 'p-rouge', name: 'Rouge brique', color: '#C2412F', finish: 'gloss', price: 200 },
  { id: 'p-mat', name: 'Gris mat', color: '#5E5E66', finish: 'matte', price: 800 },
  { id: 'p-chrome', name: 'Chrome', color: '#D9DCE3', finish: 'chrome', price: 800 },
  { id: 'p-neon', name: 'Néon', color: '#2A1E3A', finish: 'neon', glow: '#FF4FD8', price: 800 },
];

/** Jantes : forme et couleur. */
export const RIMS = [
  { id: 'r-classic', name: 'Classiques', color: '#C9CCD3', spokes: 5, price: 300 },
  { id: 'r-noir', name: 'Noir satin', color: '#26262B', spokes: 6, price: 300 },
  { id: 'r-or', name: 'Or', color: '#D8B04A', spokes: 10, price: 300 },
  { id: 'r-orange', name: 'Orange', color: '#F26B3A', spokes: 3, price: 300 },
  { id: 'r-plein', name: 'Pleines blanches', color: '#EDEAE4', spokes: 0, price: 300 },
];

/** Couleur des traces de drift. */
export const TRAILS = [
  { id: 't-noir', name: 'Gomme noire', color: '#141416', price: 400 },
  { id: 't-orange', name: 'Orange', color: '#F26B3A', price: 400 },
  { id: 't-rose', name: 'Rose', color: '#F2A07B', price: 400 },
  { id: 't-jaune', name: 'Jaune', color: '#F5D94A', price: 400 },
  { id: 't-vert', name: 'Vert', color: '#6BA368', price: 400 },
];

/** Klaxons : chaque son est un fichier de public/audio. */
export const HORNS = [
  { id: 'h-classic', name: 'Classique', file: 'horn-classic.wav', price: 150 },
  { id: 'h-double', name: 'Double ton', file: 'horn-double.wav', price: 150 },
  { id: 'h-truck', name: 'Poids lourd', file: 'horn-truck.wav', price: 150 },
  { id: 'h-melodie', name: 'Mélodie', file: 'horn-melody.wav', price: 150 },
];

/** Cosmétiques possédés dès le départ. */
export const STARTER_COSMETICS = {
  paints: ['p-orange'],
  rims: ['r-classic'],
  trails: ['t-noir'],
  horns: ['h-classic'],
};

export const COSMETIC_CATEGORIES = {
  paints: { label: 'Peintures', list: PAINTS, slot: 'paint' },
  rims: { label: 'Jantes', list: RIMS, slot: 'rims' },
  trails: { label: 'Traces', list: TRAILS, slot: 'trail' },
  horns: { label: 'Klaxons', list: HORNS, slot: 'horn' },
};

export function findCosmetic(category, id) {
  const cat = COSMETIC_CATEGORIES[category];
  return cat ? cat.list.find((c) => c.id === id) : undefined;
}
