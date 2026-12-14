// Garage : choix de la voiture, améliorations (3 niveaux par pièce et par voiture)
// et équipement des cosmétiques possédés. Calcule les stats « avant / après » affichées
// sur les barres du garage.

import { getCar, STAT_MAX } from '../config/cars.js';
import { UPGRADES, UPGRADE_MAX_LEVEL, getUpgrade } from '../config/upgrades.js';
import { COSMETIC_CATEGORIES } from '../config/cosmetics.js';

export const STAT_LABELS = { speed: 'Vitesse', accel: 'Accélération', grip: 'Adhérence', drift: 'Drift' };

export class Garage {
  constructor(saves, wallet) {
    this.saves = saves;
    this.wallet = wallet;
    this.listeners = new Set();
  }

  get data() {
    return this.saves.data;
  }

  onChange(fn) {
    this.listeners.add(fn);
  }

  _changed() {
    for (const fn of this.listeners) fn(this.selected);
  }

  get selected() {
    return this.data.selectedCar;
  }

  select(carId) {
    if (!this.data.ownedCars.includes(carId)) return false;
    this.data.selectedCar = carId;
    this.saves.save();
    this._changed();
    return true;
  }

  levels(carId) {
    return this.data.upgrades[carId] || Object.fromEntries(UPGRADES.map((u) => [u.id, 0]));
  }

  /** Stats effectives (améliorations comprises), plafonnées à 10. */
  stats(carId, levels = this.levels(carId)) {
    const s = { ...getCar(carId).stats };
    for (const u of UPGRADES) {
      if (u.stat) s[u.stat] = Math.min(STAT_MAX, s[u.stat] + u.perLevel * (levels[u.id] || 0));
    }
    return s;
  }

  suspensionLevel(carId) {
    return this.levels(carId).suspension || 0;
  }

  /** Stats si l'amélioration `upgradeId` passait au niveau suivant (aperçu du garage). */
  previewStats(carId, upgradeId) {
    const lv = { ...this.levels(carId) };
    lv[upgradeId] = Math.min(UPGRADE_MAX_LEVEL, (lv[upgradeId] || 0) + 1);
    return this.stats(carId, lv);
  }

  /** Prix du prochain niveau, ou null si le maximum est atteint. */
  nextPrice(carId, upgradeId) {
    const level = this.levels(carId)[upgradeId] || 0;
    if (level >= UPGRADE_MAX_LEVEL) return null;
    return getUpgrade(upgradeId).prices[level];
  }

  /** @returns {{ok:boolean, reason?:string}} */
  buyUpgrade(carId, upgradeId) {
    if (!this.data.ownedCars.includes(carId)) return { ok: false, reason: 'Voiture non possédée.' };
    const up = getUpgrade(upgradeId);
    if (!up) return { ok: false, reason: 'Amélioration inconnue.' };
    const price = this.nextPrice(carId, upgradeId);
    if (price === null) return { ok: false, reason: 'Niveau maximal atteint.' };
    if (!this.wallet.spend(price, `${up.name} ${getCar(carId).name}`)) return { ok: false, reason: 'Pas assez de NeoCoins.' };
    this.data.upgrades[carId][upgradeId] = (this.data.upgrades[carId][upgradeId] || 0) + 1;
    this.saves.saveNow();
    this._changed();
    return { ok: true };
  }

  look(carId) {
    return { ...this.data.cosmetics.equipped[carId] };
  }

  /** Équipe un cosmétique possédé sur une voiture. */
  equip(carId, category, id) {
    const cat = COSMETIC_CATEGORIES[category];
    if (!cat || !this.data.cosmetics.owned[category].includes(id)) return false;
    this.data.cosmetics.equipped[carId][cat.slot] = id;
    this.saves.save();
    this._changed();
    return true;
  }
}
