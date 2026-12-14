// Règles du pseudo, partagées par le jeu et par le serveur (functions/api/scores.js).
// Fichier pur : aucune dépendance au navigateur.
// - 3 à 16 caractères : lettres (accents compris), chiffres, espace, tiret, point, tiret bas ;
// - pas de mots injurieux ou haineux, même déguisés (chiffres à la place des lettres, séparateurs).

export const PSEUDO_MIN = 3;
export const PSEUDO_MAX = 16;
const ALLOWED = /^[\p{L}\p{N}][\p{L}\p{N} _.\-]*$/u;

// Racines refusées (comparées après simplification : minuscules, sans accents, sans séparateurs,
// chiffres « leet » remplacés). Liste volontairement courte et centrée sur l'évident.
const BANNED = [
  'connard', 'connasse', 'salope', 'salaud', 'encule', 'enculer', 'pute', 'putain', 'batard',
  'nique', 'niquer', 'ntm', 'fdp', 'pd', 'pede', 'tapette', 'gouine', 'negre', 'negro', 'nazi',
  'hitler', 'bougnoul', 'youpin', 'bite', 'couille', 'chatte', 'merde', 'abruti', 'debile',
  'fuck', 'shit', 'bitch', 'cunt', 'dick', 'nigger', 'nigga', 'faggot', 'whore', 'slut', 'rape',
  'viol', 'pedo', 'pedophile', 'porn', 'sex', 'kkk', 'admin', 'moderateur', 'neodrift',
];
// Mots courts ou présents dans des mots ordinaires (« unique », « dispute », « violon »,
// « drapeau », « badminton », « Montenegro »…) : refusés seulement quand ils sont le pseudo entier
const EXACT_ONLY = new Set([
  'pd', 'ntm', 'fdp', 'kkk', 'sex', 'viol', 'bite', 'pute', 'nique', 'pede', 'pedo', 'rape',
  'dick', 'cunt', 'admin', 'negro', 'chatte', 'shit',
]);

const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's' };

/** Forme simplifiée servant à la comparaison (et à l'unicité : « Neo Drift » = « neodrift »). */
export function pseudoKey(pseudo) {
  return String(pseudo)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[0134578@$]/g, (c) => LEET[c] || c)
    .replace(/[^a-z0-9]/g, '')
    .replace(/(.)\1+/g, '$1'); // lettres répétées réduites (« fuuuck » = « fuck »)
}

/** Nettoie la saisie : espaces superflus retirés. */
export function cleanPseudo(pseudo) {
  return String(pseudo ?? '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Vérifie un pseudo.
 * @returns {{ ok: true, pseudo: string } | { ok: false, reason: string }}
 */
export function checkPseudo(input) {
  const pseudo = cleanPseudo(input);
  const len = [...pseudo].length;
  if (len < PSEUDO_MIN) return { ok: false, reason: `Ton pseudo doit faire au moins ${PSEUDO_MIN} caractères.` };
  if (len > PSEUDO_MAX) return { ok: false, reason: `Ton pseudo doit faire au plus ${PSEUDO_MAX} caractères.` };
  if (!ALLOWED.test(pseudo)) {
    return { ok: false, reason: 'Utilise des lettres, des chiffres, des espaces, des tirets ou des points. Commence par une lettre ou un chiffre.' };
  }
  const key = pseudoKey(pseudo);
  if (key.length < 2) return { ok: false, reason: 'Ton pseudo doit contenir des lettres ou des chiffres.' };
  for (const word of BANNED) {
    const w = pseudoKey(word);
    if (EXACT_ONLY.has(word) ? key === w : key.includes(w)) {
      return { ok: false, reason: 'Ce pseudo n’est pas accepté. Choisis-en un autre.' };
    }
  }
  return { ok: true, pseudo };
}
