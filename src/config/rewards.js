// Gains de NeoCoins. Une bonne course rapporte environ 150 à 300 NeoCoins.

export const REWARDS = {
  raceFinished: 50,
  medals: { bronze: 50, silver: 100, gold: 200 }, // première obtention seulement
  personalBest: 75,
  leaderboard: [
    // une seule fois par palier et par course ; les paliers atteints d'un coup sont tous versés
    { id: 'top50', label: 'Top 50', maxRank: 50, coins: 25 },
    { id: 'top10', label: 'Top 10', maxRank: 10, coins: 75 },
    { id: 'top3', label: 'Top 3', maxRank: 3, coins: 150 },
    { id: 'first', label: '1er', maxRank: 1, coins: 300 },
  ],
  driftPointsPerCoin: 1000, // 1 NeoCoin par tranche de 1 000 points de drift
  driftCoinsPerHourCap: 150, // anti-farm : plafond par heure de jeu
  hiddenCoin: 25,
  allHiddenCoinsBonus: 500,
  dailyChallenge: 100,
  startingCoins: 0,
};

/**
 * Défis du jour : un défi est choisi chaque jour à partir de la date (sans serveur).
 * `type` indique ce qui est mesuré, `goal` l'objectif.
 */
export const DAILY_CHALLENGES = [
  { id: 'drift20k', type: 'driftPoints', goal: 20000, text: 'Faire 20 000 points de drift' },
  { id: 'drift35k', type: 'driftPoints', goal: 35000, text: 'Faire 35 000 points de drift' },
  { id: 'combo5', type: 'bestCombo', goal: 5, text: 'Atteindre un combo de drift ×5' },
  { id: 'lac', type: 'raceFinish', goal: 1, track: 'lac', text: 'Terminer le Circuit du Lac' },
  { id: 'col', type: 'raceFinish', goal: 1, track: 'col', text: 'Terminer le Sprint du Col' },
  { id: 'coins3', type: 'hiddenCoins', goal: 3, text: 'Ramasser 3 NeoCoins cachés' },
  { id: 'km10', type: 'distance', goal: 10000, text: 'Rouler 10 km' },
  { id: 'single8k', type: 'singleCombo', goal: 8000, text: 'Encaisser un combo de 8 000 points' },
];
