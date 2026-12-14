// Sauvegarde de NeoDrift (Game Forge · save-systems) :
// - tout est gardé dans le localStorage du navigateur, au format JSON versionné ;
// - écriture « sûre » : la sauvegarde précédente est d'abord copiée dans une clé de secours,
//   et au chargement on retombe sur la copie de secours si la principale est illisible ;
// - migrations : une ancienne sauvegarde est mise à jour vers la version actuelle ;
// - validation : chaque champ est vérifié et corrigé (jamais de partie bloquée par une donnée abîmée) ;
// - code de sauvegarde : la progression est compressée puis encodée en texte, pour la copier
//   sur un autre appareil ou navigateur (les fantômes, plus lourds, n'y sont pas inclus).

import { CARS } from '../config/cars.js';
import { UPGRADES, UPGRADE_MAX_LEVEL } from '../config/upgrades.js';
import { COSMETIC_CATEGORIES, STARTER_COSMETICS } from '../config/cosmetics.js';
import { DEFAULT_OPTIONS, QUALITY } from '../config/settings.js';
import { RACE_IDS } from '../config/races.js';
import { REWARDS } from '../config/rewards.js';
import { COLLECTIBLE_SPOTS } from '../world/collectibleSpots.js';

export const SAVE_VERSION = 1;
const KEY = 'neodrift.save';
const BACKUP_KEY = 'neodrift.save.backup';
const GHOST_KEY = (track) => `neodrift.ghost.${track}`;
const CODE_PREFIX = 'ND1';

function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function emptyUpgrades() {
  return Object.fromEntries(UPGRADES.map((u) => [u.id, 0]));
}

/** Équipement par défaut d'une voiture (sa peinture d'origine). */
export function defaultLook(carId) {
  const car = CARS.find((c) => c.id === carId) || CARS[0];
  return { paint: car.defaultPaint, rims: car.defaultRims || 'r-classic', trail: 't-noir', horn: 'h-classic' };
}

/** Nouvelle partie. */
export function createDefaultSave() {
  return {
    version: SAVE_VERSION,
    playerId: uuid(),
    createdAt: Date.now(),
    pseudo: null,
    coins: REWARDS.startingCoins,
    ownedCars: ['pulse'],
    selectedCar: 'pulse',
    upgrades: { pulse: emptyUpgrades() },
    cosmetics: {
      owned: structuredClone(STARTER_COSMETICS),
      equipped: { pulse: defaultLook('pulse') },
    },
    records: Object.fromEntries(RACE_IDS.map((id) => [id, null])),
    medalsRewarded: Object.fromEntries(RACE_IDS.map((id) => [id, []])),
    tiersRewarded: Object.fromEntries(RACE_IDS.map((id) => [id, []])),
    hiddenCoins: [],
    allCoinsBonusPaid: false,
    drift: { hour: 0, coinsThisHour: 0, carryPoints: 0 },
    stats: { playSeconds: 0, distanceM: 0, driftPoints: 0, racesFinished: 0, bestCombo: 0 },
    daily: { date: '', progress: 0, done: false },
    options: { ...DEFAULT_OPTIONS },
    pendingScores: [],
    // meilleur temps accepté par le serveur du classement, par course
    submitted: {},
  };
}

/** Migrations successives : MIGRATIONS[n] transforme une sauvegarde version n en version n + 1. */
const MIGRATIONS = {
  // 0 : prototypes sans numéro de version — on garde pseudo, pièces et voitures possédées
  0: (s) => ({ ...createDefaultSave(), pseudo: s.pseudo ?? null, coins: s.coins ?? 0, ownedCars: s.ownedCars ?? ['pulse'], version: 1 }),
};

function migrate(save) {
  let s = save;
  let v = Number.isInteger(s.version) ? s.version : 0;
  while (v < SAVE_VERSION) {
    const step = MIGRATIONS[v];
    if (!step) throw new Error(`Version de sauvegarde inconnue : ${v}`);
    s = step(s);
    v = s.version;
  }
  if (v > SAVE_VERSION) throw new Error('Sauvegarde créée par une version plus récente du jeu');
  return s;
}

const isInt = (n) => Number.isInteger(n) && n >= 0;

/** Vérifie et corrige chaque champ (une donnée abîmée ne doit jamais bloquer la partie). */
function sanitize(raw) {
  const d = createDefaultSave();
  const s = { ...d, ...raw };
  if (typeof s.playerId !== 'string' || s.playerId.length < 8) s.playerId = d.playerId;
  if (s.pseudo !== null && (typeof s.pseudo !== 'string' || s.pseudo.length > 16)) s.pseudo = null;
  s.coins = isInt(s.coins) ? Math.min(s.coins, 9_999_999) : 0;
  const carIds = CARS.map((c) => c.id);
  s.ownedCars = Array.isArray(s.ownedCars) ? [...new Set(s.ownedCars.filter((id) => carIds.includes(id)))] : ['pulse'];
  if (!s.ownedCars.includes('pulse')) s.ownedCars.unshift('pulse');
  if (!s.ownedCars.includes(s.selectedCar)) s.selectedCar = 'pulse';
  const up = {};
  for (const id of s.ownedCars) {
    const src = s.upgrades?.[id] || {};
    up[id] = Object.fromEntries(UPGRADES.map((u) => [u.id, isInt(src[u.id]) ? Math.min(src[u.id], UPGRADE_MAX_LEVEL) : 0]));
  }
  s.upgrades = up;
  const owned = {};
  for (const [cat, def] of Object.entries(COSMETIC_CATEGORIES)) {
    const list = Array.isArray(s.cosmetics?.owned?.[cat]) ? s.cosmetics.owned[cat] : [];
    owned[cat] = [...new Set([...STARTER_COSMETICS[cat], ...list.filter((id) => def.list.some((c) => c.id === id))])];
  }
  // la peinture et les jantes d'origine de chaque voiture possédée sont offertes avec la voiture
  for (const id of s.ownedCars) {
    const { paint: p, rims: r } = defaultLook(id);
    if (!owned.paints.includes(p)) owned.paints.push(p);
    if (owned.rims && !owned.rims.includes(r)) owned.rims.push(r);
  }
  const equipped = {};
  for (const id of s.ownedCars) {
    const e = { ...defaultLook(id), ...(s.cosmetics?.equipped?.[id] || {}) };
    for (const [cat, def] of Object.entries(COSMETIC_CATEGORIES)) {
      if (!owned[cat].includes(e[def.slot])) e[def.slot] = defaultLook(id)[def.slot];
    }
    equipped[id] = e;
  }
  s.cosmetics = { owned, equipped };
  const records = {};
  for (const id of RACE_IDS) {
    const r = s.records?.[id];
    records[id] = r && isInt(r.timeMs) && Array.isArray(r.splits) ? r : null;
  }
  s.records = records;
  for (const key of ['medalsRewarded', 'tiersRewarded']) {
    s[key] = Object.fromEntries(RACE_IDS.map((id) => [id, Array.isArray(s[key]?.[id]) ? s[key][id].filter((x) => typeof x === 'string') : []]));
  }
  const spotIds = COLLECTIBLE_SPOTS.map((c) => c.id);
  s.hiddenCoins = Array.isArray(s.hiddenCoins) ? [...new Set(s.hiddenCoins.filter((id) => spotIds.includes(id)))] : [];
  s.allCoinsBonusPaid = !!s.allCoinsBonusPaid;
  s.drift = { ...d.drift, ...(s.drift || {}) };
  s.stats = { ...d.stats, ...(s.stats || {}) };
  s.daily = { ...d.daily, ...(s.daily || {}) };
  s.options = { ...DEFAULT_OPTIONS, ...(s.options || {}) };
  if (!QUALITY[s.options.quality]) s.options.quality = DEFAULT_OPTIONS.quality;
  s.options.musicVolume = Math.min(1, Math.max(0, Number(s.options.musicVolume) || 0));
  s.options.sfxVolume = Math.min(1, Math.max(0, Number(s.options.sfxVolume) || 0));
  if (!['chase', 'hood'].includes(s.options.camera)) s.options.camera = 'chase';
  if (!['stick', 'buttons', 'tilt'].includes(s.options.steering)) s.options.steering = 'stick';
  if (!['s', 'm', 'l'].includes(s.options.touchSize)) s.options.touchSize = 'm';
  for (const k of ['autoThrottle', 'haptics', 'fullscreen']) s.options[k] = Boolean(s.options[k]);
  s.pendingScores = Array.isArray(s.pendingScores) ? s.pendingScores.slice(-20) : [];
  s.submitted = Object.fromEntries(RACE_IDS.filter((id) => isInt(s.submitted?.[id])).map((id) => [id, s.submitted[id]]));
  s.version = SAVE_VERSION;
  return s;
}

// --- Encodage du code de sauvegarde -----------------------------------------------------------

async function compress(text) {
  const bytes = new TextEncoder().encode(text);
  if (typeof CompressionStream === 'undefined') return { method: 'r', bytes };
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return { method: 'z', bytes: new Uint8Array(await new Response(stream).arrayBuffer()) };
}

async function decompress(method, bytes) {
  if (method === 'r') return new TextDecoder().decode(bytes);
  if (typeof DecompressionStream === 'undefined') throw new Error('Ce navigateur ne sait pas lire ce code.');
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new TextDecoder().decode(await new Response(stream).arrayBuffer());
}

function toB64url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(str) {
  const b = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

/** Somme de contrôle courte (détecte un code mal copié). */
function checksum(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36).slice(0, 5).padStart(5, '0');
}

// --- Gestionnaire --------------------------------------------------------------------------

export class SaveManager {
  constructor(storage = window.localStorage) {
    this.storage = storage;
    this.data = null;
    this.listeners = new Set();
    this._timer = 0;
    this.lastError = null;
  }

  /** Charge la sauvegarde (ou en crée une). Renvoie { data, isNew, recovered }. */
  load() {
    let isNew = false;
    let recovered = false;
    const read = (key) => {
      const raw = this.storage.getItem(key);
      if (!raw) return null;
      return sanitize(migrate(JSON.parse(raw)));
    };
    try {
      this.data = read(KEY);
    } catch (err) {
      console.warn('Sauvegarde principale illisible, utilisation de la copie de secours', err);
      try {
        this.data = read(BACKUP_KEY);
        recovered = !!this.data;
        // la sauvegarde abîmée ne doit pas écraser la copie de secours à l'écriture suivante
        if (recovered) this.storage.removeItem(KEY);
      } catch {
        this.data = null;
      }
    }
    if (!this.data) {
      this.data = createDefaultSave();
      isNew = true;
    }
    this.saveNow();
    return { data: this.data, isNew, recovered };
  }

  /** Enregistre tout de suite (copie de secours de l'état précédent, puis écriture). */
  saveNow() {
    clearTimeout(this._timer);
    this._timer = 0;
    try {
      const prev = this.storage.getItem(KEY);
      if (prev) this.storage.setItem(BACKUP_KEY, prev);
      this.storage.setItem(KEY, JSON.stringify(this.data));
      this.lastError = null;
    } catch (err) {
      // stockage plein ou désactivé (navigation privée) : la partie continue en mémoire
      this.lastError = err;
      console.warn('Sauvegarde impossible', err);
    }
    for (const fn of this.listeners) fn(this.data);
  }

  /** Enregistre un peu plus tard (regroupe les modifications rapprochées). */
  save() {
    if (this._timer) return;
    this._timer = setTimeout(() => this.saveNow(), 400);
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  // --- Fantômes (stockés à part : plus lourds) ---

  loadGhost(trackId) {
    try {
      const raw = this.storage.getItem(GHOST_KEY(trackId));
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  saveGhost(trackId, ghost) {
    try {
      this.storage.setItem(GHOST_KEY(trackId), JSON.stringify(ghost));
    } catch (err) {
      console.warn('Fantôme non enregistré (stockage plein)', err);
    }
  }

  // --- Code de sauvegarde ---

  /** Code texte de la progression, à copier sur un autre appareil. */
  async exportCode() {
    const { pendingScores, ...rest } = this.data;
    const json = JSON.stringify(rest);
    const { method, bytes } = await compress(json);
    const body = method + toB64url(bytes);
    return `${CODE_PREFIX}-${checksum(body)}-${body}`;
  }

  /**
   * Lit un code de sauvegarde. Ne remplace rien : renvoie les données pour confirmation.
   * @returns {Promise<object>} sauvegarde validée
   */
  async parseCode(code) {
    const clean = String(code).trim().replace(/\s+/g, '');
    const parts = clean.split('-');
    if (parts.length < 3 || parts[0] !== CODE_PREFIX) throw new Error('Ce texte n’est pas un code de sauvegarde NeoDrift.');
    const sum = parts[1];
    const body = parts.slice(2).join('-');
    if (checksum(body) !== sum) throw new Error('Le code est incomplet ou mal copié. Copie-le à nouveau en entier.');
    let json;
    try {
      json = await decompress(body[0], fromB64url(body.slice(1)));
    } catch {
      throw new Error('Le code est illisible. Copie-le à nouveau en entier.');
    }
    return sanitize(migrate(JSON.parse(json)));
  }

  /** Remplace la progression par celle d'un code (après confirmation du joueur). */
  applyImported(saveData) {
    const pending = this.data.pendingScores;
    this.data = sanitize({ ...saveData, pendingScores: pending });
    this.saveNow();
  }
}
