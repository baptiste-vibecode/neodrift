// Tests de l'économie et de la sauvegarde (sans navigateur).
// Usage : npm run test:economy
// Vérifie : gains de course, médailles et paliers versés une seule fois, plafond de drift,
// pièces cachées et bonus, achats (refus si solde insuffisant), améliorations, équipement,
// copie de secours, migration, code de sauvegarde exporté puis réimporté.

import assert from 'node:assert/strict';
import { SaveManager, createDefaultSave } from '../src/save/SaveManager.js';
import { Wallet } from '../src/economy/Wallet.js';
import { Rewards, challengeFor, todayKey } from '../src/economy/Rewards.js';
import { Shop } from '../src/economy/Shop.js';
import { Garage } from '../src/economy/Garage.js';
import { REWARDS } from '../src/config/rewards.js';
import { COLLECTIBLE_SPOTS } from '../src/world/collectibleSpots.js';

/** Stockage en mémoire qui imite le localStorage. */
class MemoryStorage {
  constructor() {
    this.map = new Map();
  }
  getItem(k) {
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    this.map.set(k, String(v));
  }
  removeItem(k) {
    this.map.delete(k);
  }
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  ok  ${name}`);
}

function setup() {
  const storage = new MemoryStorage();
  const saves = new SaveManager(storage);
  saves.load();
  const wallet = new Wallet(saves);
  const rewards = new Rewards(saves, wallet);
  saves.data.daily.done = true; // défi du jour neutralisé : les tests ne dépendent pas de la date
  return { storage, saves, wallet, rewards, shop: new Shop(saves, wallet), garage: new Garage(saves, wallet) };
}

console.log('Économie et sauvegarde');

await test('nouvelle partie : Pulse offerte, 0 NeoCoin', () => {
  const { saves } = setup();
  assert.deepEqual(saves.data.ownedCars, ['pulse']);
  assert.equal(saves.data.coins, 0);
});

await test('course terminée avec médaille d’or : course + 3 médailles, une seule fois', () => {
  const { rewards, wallet } = setup();
  const r = { trackId: 'col', timeMs: 80000, splits: [1, 2, 3, 4, 5, 6, 7, 80000], medal: 'gold', car: 'pulse' };
  const first = rewards.raceFinished(r);
  assert.equal(first.total, REWARDS.raceFinished + 50 + 100 + 200);
  const second = rewards.raceFinished({ ...r, timeMs: 79000 });
  // seconde fois : course terminée + record battu, plus de médaille
  assert.equal(second.total, REWARDS.raceFinished + REWARDS.personalBest);
  assert.equal(wallet.balance, first.total + second.total);
});

await test('paliers du classement versés une seule fois chacun', () => {
  const { rewards, wallet } = setup();
  rewards.leaderboardRank('lac', 8); // top 50 + top 10
  assert.equal(wallet.balance, 25 + 75);
  rewards.leaderboardRank('lac', 5);
  assert.equal(wallet.balance, 100);
  rewards.leaderboardRank('lac', 1); // top 3 + 1er
  assert.equal(wallet.balance, 100 + 150 + 300);
});

await test('drift : 1 NeoCoin / 1 000 points, plafond de 150 par heure de jeu', () => {
  const { rewards, wallet, saves } = setup();
  rewards.driftBanked(2500, 2);
  assert.equal(wallet.balance, 2);
  rewards.driftBanked(500, 1); // le reste (500) + 500 = 1 NeoCoin
  assert.equal(wallet.balance, 3);
  rewards.driftBanked(1_000_000, 8);
  assert.equal(wallet.balance, 150);
  saves.data.stats.playSeconds = 3601; // heure de jeu suivante
  rewards.driftBanked(5000, 1);
  assert.equal(wallet.balance, 155);
});

await test('pièces cachées : 25 chacune, une seule fois, bonus de 500 pour les 30', () => {
  const { rewards, wallet } = setup();
  assert.equal(rewards.hiddenCoin('c01'), 25);
  assert.equal(rewards.hiddenCoin('c01'), 0);
  for (const s of COLLECTIBLE_SPOTS) rewards.hiddenCoin(s.id);
  assert.equal(wallet.balance, 30 * 25 + 500);
});

await test('défi du jour : identique pour une même date, récompensé une fois', () => {
  assert.equal(challengeFor('2026-12-13').id, challengeFor('2026-12-13').id);
  const ids = new Set();
  for (let d = 1; d <= 28; d++) ids.add(challengeFor(`2027-02-${String(d).padStart(2, '0')}`).id);
  assert.ok(ids.size >= 4, 'les défis varient selon les jours');
  const { rewards, saves, wallet } = setup();
  saves.data.daily.done = false;
  assert.equal(saves.data.daily.date, todayKey());
  const c = rewards.daily;
  // on remplit l'objectif du défi du jour, quel qu'il soit
  const big = 1e7;
  if (c.type === 'raceFinish') rewards.raceFinished({ trackId: c.track, timeMs: 200000, splits: [], medal: null, car: 'pulse' });
  else if (c.type === 'hiddenCoins') for (const s of COLLECTIBLE_SPOTS.slice(0, c.goal)) rewards.hiddenCoin(s.id);
  else if (c.type === 'distance') rewards.tick(1, c.goal);
  else rewards.driftBanked(c.goal, c.goal);
  assert.equal(rewards.daily.done, true);
  const before = wallet.balance;
  rewards.tick(1, big);
  rewards.driftBanked(0, 1);
  assert.equal(wallet.balance, before, 'récompensé une seule fois');
});

await test('achat refusé sans NeoCoins, accepté ensuite, pas de double achat', () => {
  const { shop, wallet, saves } = setup();
  assert.equal(shop.buyCar('vandal').ok, false);
  wallet.add(2000);
  assert.equal(shop.buyCar('vandal').ok, true);
  assert.equal(wallet.balance, 500);
  assert.equal(shop.buyCar('vandal').ok, false);
  assert.ok(saves.data.cosmetics.owned.paints.includes('p-nuit'), 'peinture d’origine offerte');
});

await test('améliorations : 3 niveaux, prix croissants, stats plafonnées', () => {
  const { garage, wallet } = setup();
  wallet.add(10000);
  assert.equal(garage.nextPrice('pulse', 'engine'), 300);
  assert.equal(garage.previewStats('pulse', 'engine').speed, 4.5);
  for (let i = 0; i < 3; i++) assert.equal(garage.buyUpgrade('pulse', 'engine').ok, true);
  assert.equal(garage.buyUpgrade('pulse', 'engine').ok, false);
  assert.equal(garage.stats('pulse').speed, 5.5);
  assert.equal(wallet.balance, 10000 - 300 - 700 - 1500);
});

await test('cosmétiques : on n’équipe que ce que l’on possède', () => {
  const { shop, garage, wallet } = setup();
  assert.equal(garage.equip('pulse', 'paints', 'p-neon'), false);
  wallet.add(800);
  assert.equal(shop.buyCosmetic('paints', 'p-neon').ok, true);
  assert.equal(garage.equip('pulse', 'paints', 'p-neon'), true);
  assert.equal(garage.look('pulse').paint, 'p-neon');
});

await test('sauvegarde abîmée : retour à la copie de secours', () => {
  const { storage, saves, wallet } = setup();
  wallet.add(1234);
  saves.saveNow();
  saves.saveNow(); // la copie de secours contient maintenant 1234
  storage.setItem('neodrift.save', '{abîmé');
  const again = new SaveManager(storage);
  const res = again.load();
  assert.equal(res.recovered, true);
  assert.equal(again.data.coins, 1234);
});

await test('migration d’une ancienne sauvegarde sans version', () => {
  const storage = new MemoryStorage();
  storage.setItem('neodrift.save', JSON.stringify({ pseudo: 'Ancien', coins: 42, ownedCars: ['pulse', 'kaze'] }));
  const s = new SaveManager(storage);
  s.load();
  assert.equal(s.data.version, 1);
  assert.equal(s.data.coins, 42);
  assert.deepEqual(s.data.ownedCars, ['pulse', 'kaze']);
  assert.ok(s.data.upgrades.kaze, 'améliorations créées pour la voiture migrée');
});

await test('valeurs invalides corrigées (pièces négatives, voiture inconnue)', () => {
  const storage = new MemoryStorage();
  storage.setItem('neodrift.save', JSON.stringify({ ...createDefaultSave(), coins: -50, ownedCars: ['pulse', 'fusée'], selectedCar: 'fusée' }));
  const s = new SaveManager(storage);
  s.load();
  assert.equal(s.data.coins, 0);
  assert.deepEqual(s.data.ownedCars, ['pulse']);
  assert.equal(s.data.selectedCar, 'pulse');
});

await test('code de sauvegarde : export puis import sur un autre appareil', async () => {
  const a = setup();
  a.wallet.add(5000);
  a.shop.buyCar('kaze');
  a.saves.data.pseudo = 'Testeur';
  const code = await a.saves.exportCode();
  assert.match(code, /^ND1-/);
  const b = setup();
  const parsed = await b.saves.parseCode(code);
  b.saves.applyImported(parsed);
  assert.equal(b.saves.data.coins, 1000);
  assert.equal(b.saves.data.pseudo, 'Testeur');
  assert.equal(b.saves.data.playerId, a.saves.data.playerId);
  assert.ok(b.saves.data.ownedCars.includes('kaze'));
  await assert.rejects(b.saves.parseCode(code.slice(0, -4)), /mal copié|illisible/);
  await assert.rejects(b.saves.parseCode('bonjour'), /pas un code/);
});

console.log(`\n${passed} tests réussis.`);
