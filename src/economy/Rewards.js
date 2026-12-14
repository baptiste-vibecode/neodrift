// Gains de NeoCoins (valeurs dans src/config/rewards.js) :
// - course terminée, médailles (première obtention de chaque médaille), record personnel battu ;
// - paliers du classement en ligne (Top 50, Top 10, Top 3, 1er), une seule fois par palier et par course ;
// - drift : 1 NeoCoin par tranche de 1 000 points, plafonné à 150 NeoCoins par heure de jeu ;
// - NeoCoins cachés (25 chacun, 500 de bonus pour les 30) ;
// - défi du jour : choisi à partir de la date, sans serveur, récompensé une fois par jour.

import { REWARDS, DAILY_CHALLENGES } from '../config/rewards.js';
import { MEDAL_LABELS } from '../config/races.js';
import { COLLECTIBLE_SPOTS } from '../world/collectibleSpots.js';

const MEDAL_ORDER = ['bronze', 'silver', 'gold'];

/** Date locale « AAAA-MM-JJ ». */
export function todayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Défi du jour : même défi pour tout le monde le même jour (hachage de la date). */
export function challengeFor(dateKey) {
  let h = 2166136261;
  for (let i = 0; i < dateKey.length; i++) {
    h ^= dateKey.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return DAILY_CHALLENGES[(h >>> 0) % DAILY_CHALLENGES.length];
}

export class Rewards {
  /**
   * @param {import('../save/SaveManager.js').SaveManager} saves
   * @param {import('./Wallet.js').Wallet} wallet
   */
  constructor(saves, wallet) {
    this.saves = saves;
    this.wallet = wallet;
    this.listeners = new Set();
    this._refreshDaily();
  }

  get data() {
    return this.saves.data;
  }

  /** Abonnement aux messages de gain (pour l'affichage). */
  onReward(fn) {
    this.listeners.add(fn);
  }

  _give(coins, label) {
    const n = this.wallet.add(coins, label);
    if (n) for (const fn of this.listeners) fn({ coins: n, label });
    return n;
  }

  // --- Courses -------------------------------------------------------------------------------

  /**
   * Course terminée. Met à jour record et statistiques, verse les gains.
   * @returns {{ lines: Array<{label:string, coins:number}>, total:number }}
   */
  raceFinished(result) {
    const d = this.data;
    const lines = [];
    const add = (label, coins) => {
      lines.push({ label, coins });
    };
    add('Course terminée', REWARDS.raceFinished);
    // médailles : chaque médaille atteinte pour la première fois est récompensée
    if (result.medal) {
      const reached = MEDAL_ORDER.slice(0, MEDAL_ORDER.indexOf(result.medal) + 1);
      for (const m of reached) {
        if (!d.medalsRewarded[result.trackId].includes(m)) {
          d.medalsRewarded[result.trackId].push(m);
          add(`Première médaille ${MEDAL_LABELS[m].toLowerCase()}`, REWARDS.medals[m]);
        }
      }
    }
    const prev = d.records[result.trackId];
    if (!prev || result.timeMs < prev.timeMs) {
      if (prev) add('Record personnel battu', REWARDS.personalBest);
      d.records[result.trackId] = {
        timeMs: result.timeMs,
        splits: result.splits,
        car: result.car,
        medal: result.medal,
        date: Date.now(),
      };
    }
    d.stats.racesFinished++;
    let total = 0;
    for (const l of lines) total += this._give(l.coins, l.label);
    // défi du jour éventuellement validé par cette course (affiché dans le bilan)
    const daily = this._progress('raceFinish', 1, result.trackId);
    if (daily) {
      lines.push(daily);
      total += daily.coins;
    }
    this.saves.saveNow();
    return { lines, total };
  }

  /** Rang obtenu au classement en ligne : verse les paliers jamais atteints sur cette course. */
  leaderboardRank(trackId, rank) {
    if (!Number.isInteger(rank) || rank < 1) return [];
    const got = this.data.tiersRewarded[trackId];
    const lines = [];
    for (const tier of REWARDS.leaderboard) {
      if (rank <= tier.maxRank && !got.includes(tier.id)) {
        got.push(tier.id);
        lines.push({ label: `Classement : ${tier.label}`, coins: tier.coins });
        this._give(tier.coins, `Classement : ${tier.label}`);
      }
    }
    this.saves.save();
    return lines;
  }

  // --- Drift ---------------------------------------------------------------------------------

  /** Combo de drift encaissé. Renvoie les NeoCoins gagnés. */
  driftBanked(points, multiplier) {
    const d = this.data;
    d.stats.driftPoints += points;
    d.stats.bestCombo = Math.max(d.stats.bestCombo, points);
    this._progress('driftPoints', points);
    this._progress('bestCombo', multiplier);
    this._progress('singleCombo', points);
    // plafond par heure de jeu
    const hour = Math.floor(d.stats.playSeconds / 3600);
    if (d.drift.hour !== hour) {
      d.drift.hour = hour;
      d.drift.coinsThisHour = 0;
    }
    d.drift.carryPoints += points;
    const coins = Math.floor(d.drift.carryPoints / REWARDS.driftPointsPerCoin);
    d.drift.carryPoints -= coins * REWARDS.driftPointsPerCoin;
    const allowed = Math.max(0, Math.min(coins, REWARDS.driftCoinsPerHourCap - d.drift.coinsThisHour));
    d.drift.coinsThisHour += allowed;
    this.saves.save();
    return allowed ? this._give(allowed, 'Drift') : 0;
  }

  get driftCapReached() {
    return this.data.drift.coinsThisHour >= REWARDS.driftCoinsPerHourCap && this.data.drift.hour === Math.floor(this.data.stats.playSeconds / 3600);
  }

  // --- Pièces cachées --------------------------------------------------------------------------

  hiddenCoin(id) {
    const d = this.data;
    if (d.hiddenCoins.includes(id)) return 0;
    d.hiddenCoins.push(id);
    let total = this._give(REWARDS.hiddenCoin, `NeoCoin caché ${d.hiddenCoins.length}/${COLLECTIBLE_SPOTS.length}`);
    this._progress('hiddenCoins', 1);
    if (d.hiddenCoins.length >= COLLECTIBLE_SPOTS.length && !d.allCoinsBonusPaid) {
      d.allCoinsBonusPaid = true;
      total += this._give(REWARDS.allHiddenCoinsBonus, 'Les 30 NeoCoins cachés trouvés');
    }
    this.saves.saveNow();
    return total;
  }

  // --- Temps de jeu, distance ---------------------------------------------------------------

  tick(dt, distance) {
    const d = this.data;
    d.stats.playSeconds += dt;
    d.stats.distanceM += distance;
    this._progress('distance', distance);
  }

  // --- Défi du jour --------------------------------------------------------------------------

  _refreshDaily() {
    // la date n'est relue qu'une fois par seconde (appelé à chaque pas de physique)
    const now = Date.now();
    if (this._dailyCheckedAt && now - this._dailyCheckedAt < 1000) return;
    this._dailyCheckedAt = now;
    const key = todayKey();
    const daily = this.data.daily;
    if (daily.date !== key) {
      daily.date = key;
      daily.progress = 0;
      daily.done = false;
      this.saves.save();
    }
  }

  get daily() {
    this._refreshDaily();
    const c = challengeFor(this.data.daily.date);
    const p = this.data.daily;
    return { ...c, progress: Math.min(p.progress, c.goal), done: p.done, reward: REWARDS.dailyChallenge };
  }

  /** Fait avancer le défi du jour. Renvoie la ligne de gain si le défi vient d'être réussi. */
  _progress(type, amount, track) {
    this._refreshDaily();
    const c = challengeFor(this.data.daily.date);
    const p = this.data.daily;
    if (p.done || c.type !== type) return null;
    if (c.track && c.track !== track) return null;
    // « meilleur » : on garde le maximum ; « cumul » : on additionne
    if (type === 'bestCombo' || type === 'singleCombo') p.progress = Math.max(p.progress, amount);
    else p.progress += amount;
    if (p.progress >= c.goal) {
      p.done = true;
      const label = `Défi du jour : ${c.text}`;
      const coins = this._give(REWARDS.dailyChallenge, label);
      this.saves.saveNow();
      return { label, coins };
    }
    return null;
  }
}
