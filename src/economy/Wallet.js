// Porte-monnaie de NeoCoins (monnaie du jeu, sans argent réel).
// Toute entrée ou sortie passe ici : le solde ne peut jamais devenir négatif,
// chaque gain est annoncé (pour l'affichage « +50 ») et la sauvegarde suit.

export class Wallet {
  /**
   * @param {import('../save/SaveManager.js').SaveManager} saves
   */
  constructor(saves) {
    this.saves = saves;
    this.listeners = new Set();
  }

  get balance() {
    return this.saves.data.coins;
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _emit(delta, reason) {
    for (const fn of this.listeners) fn(this.balance, delta, reason);
  }

  /** Ajoute des NeoCoins. `reason` : texte affiché au joueur (« Pièce cachée »…). */
  add(amount, reason = '') {
    const n = Math.max(0, Math.floor(amount));
    if (!n) return 0;
    this.saves.data.coins = Math.min(9_999_999, this.saves.data.coins + n);
    this.saves.save();
    this._emit(n, reason);
    return n;
  }

  canAfford(price) {
    return this.balance >= price;
  }

  /** Dépense des NeoCoins. Renvoie false (sans rien changer) si le solde est insuffisant. */
  spend(price, reason = '') {
    if (!Number.isInteger(price) || price < 0 || !this.canAfford(price)) return false;
    this.saves.data.coins -= price;
    this.saves.saveNow(); // un achat est enregistré immédiatement
    this._emit(-price, reason);
    return true;
  }
}
