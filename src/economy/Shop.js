// Boutique : achat des voitures et des cosmétiques avec des NeoCoins.
// Chaque achat est vérifié (déjà possédé ? assez de NeoCoins ?) avant de débiter le porte-monnaie.
// La confirmation est demandée par l'interface avant d'appeler ces fonctions.

import { CARS } from '../config/cars.js';
import { COSMETIC_CATEGORIES, findCosmetic } from '../config/cosmetics.js';
import { UPGRADES } from '../config/upgrades.js';
import { defaultLook } from '../save/SaveManager.js';

export class Shop {
  constructor(saves, wallet) {
    this.saves = saves;
    this.wallet = wallet;
  }

  get data() {
    return this.saves.data;
  }

  ownsCar(carId) {
    return this.data.ownedCars.includes(carId);
  }

  ownsCosmetic(category, id) {
    return this.data.cosmetics.owned[category].includes(id);
  }

  /** Liste des voitures avec leur état (possédée, prix, achetable). */
  carList() {
    return CARS.map((car) => ({ car, owned: this.ownsCar(car.id), affordable: this.wallet.canAfford(car.price) }));
  }

  /** Liste des cosmétiques d'une catégorie avec leur état. */
  cosmeticList(category) {
    return COSMETIC_CATEGORIES[category].list.map((item) => ({
      item,
      owned: this.ownsCosmetic(category, item.id),
      affordable: this.wallet.canAfford(item.price),
    }));
  }

  /** @returns {{ok:boolean, reason?:string}} */
  buyCar(carId) {
    const car = CARS.find((c) => c.id === carId);
    if (!car) return { ok: false, reason: 'Voiture inconnue.' };
    if (this.ownsCar(carId)) return { ok: false, reason: 'Tu as déjà cette voiture.' };
    if (!this.wallet.spend(car.price, `Achat : ${car.name}`)) return { ok: false, reason: 'Pas assez de NeoCoins.' };
    const d = this.data;
    d.ownedCars.push(carId);
    d.upgrades[carId] = Object.fromEntries(UPGRADES.map((u) => [u.id, 0]));
    const look = defaultLook(carId);
    if (!d.cosmetics.owned.paints.includes(look.paint)) d.cosmetics.owned.paints.push(look.paint);
    if (!d.cosmetics.owned.rims.includes(look.rims)) d.cosmetics.owned.rims.push(look.rims);
    d.cosmetics.equipped[carId] = look;
    this.saves.saveNow();
    return { ok: true };
  }

  /** @returns {{ok:boolean, reason?:string}} */
  buyCosmetic(category, id) {
    const item = findCosmetic(category, id);
    if (!item) return { ok: false, reason: 'Objet inconnu.' };
    if (this.ownsCosmetic(category, id)) return { ok: false, reason: 'Tu l’as déjà.' };
    if (!this.wallet.spend(item.price, `Achat : ${item.name}`)) return { ok: false, reason: 'Pas assez de NeoCoins.' };
    this.data.cosmetics.owned[category].push(id);
    this.saves.saveNow();
    return { ok: true };
  }
}
