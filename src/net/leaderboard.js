// Classement en ligne (Cloudflare Pages Functions + D1, voir functions/api/scores.js).
// - Lecture : top 50 d'une course et la ligne du joueur, même hors du top.
// - Envoi : chaque temps est d'abord mis dans une file d'attente enregistrée dans la sauvegarde ;
//   la file est vidée dès que le réseau répond. Hors ligne, rien n'est perdu.
// - Le serveur vérifie tout (temps minimal, temps de passage cohérents, 1 envoi toutes les 30 s
//   par adresse IP, pseudo) : le jeu ne fait que transmettre.

import { checkPseudo } from './pseudoRules.js';

const API = '/api/scores';
const TIMEOUT_MS = 8000;

/** Erreur renvoyée par le serveur (code lisible par le jeu, message pour le joueur). */
export class LeaderboardError extends Error {
  constructor(code, message, status = 0, retryAfter = 0) {
    super(message);
    this.code = code;
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

async function request(url, options = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(url, { ...options, signal: ctrl.signal, headers: { 'Content-Type': 'application/json', ...(options.headers || {}) } });
  } catch {
    throw new LeaderboardError('offline', 'Classement injoignable. Vérifie ta connexion.');
  } finally {
    clearTimeout(timer);
  }
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok || !body) {
    const retry = Number(res.headers.get('Retry-After')) || (body && body.retryAfter) || 0;
    // 404/5xx sans réponse JSON : pas de serveur de classement (par exemple « npm run dev » seul)
    const code = body?.error || (res.status === 429 ? 'rate_limited' : res.status >= 500 || res.status === 404 ? 'offline' : 'error');
    const message = body?.message || (code === 'offline' ? 'Classement indisponible pour le moment.' : 'Le classement a refusé la demande.');
    throw new LeaderboardError(code, message, res.status, retry);
  }
  return body;
}

export class Leaderboard {
  /** @param {import('../save/SaveManager.js').SaveManager} saves */
  constructor(saves) {
    this.saves = saves;
    this.flushing = null;
    this.retryTimer = 0;
    this.listeners = new Set();
    this.online = true; // dernier état connu du serveur
    this.lastResults = new Map(); // résultat du dernier envoi de chaque course
    this.lastQueueReason = '';
    window.addEventListener('online', () => this.flush());
  }

  get playerId() {
    return this.saves.data.playerId;
  }

  /** Faut-il envoyer ce temps ? Oui s'il bat le meilleur temps déjà accepté par le serveur. */
  shouldSubmit(trackId, timeMs) {
    const best = this.saves.data.submitted[trackId];
    return !best || timeMs < best;
  }

  get pending() {
    return this.saves.data.pendingScores;
  }

  /** Abonnement : appelé avec ({ type: 'sent' | 'queued' | 'rejected', entry, result | error }). */
  onUpdate(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _emit(event) {
    for (const fn of this.listeners) fn(event);
  }

  /**
   * Top 50 d'une course et ligne du joueur.
   * @returns {Promise<{ top: Array<{rank:number,pseudo:string,timeMs:number,car:string,date:number}>, me: object|null, total: number }>}
   */
  async fetch(trackId) {
    const url = `${API}?track=${encodeURIComponent(trackId)}&player=${encodeURIComponent(this.playerId)}`;
    try {
      const data = await request(url);
      this.online = true;
      return data;
    } catch (err) {
      if (err.code === 'offline') this.online = false;
      throw err;
    }
  }

  /** Réserve (ou change) le pseudo du joueur sur le serveur. Hors ligne, il sera réservé au premier envoi. */
  async claimPseudo(pseudo) {
    const check = checkPseudo(pseudo);
    if (!check.ok) throw new LeaderboardError('invalid_pseudo', check.reason, 400);
    try {
      return await request(API, { method: 'POST', body: JSON.stringify({ action: 'pseudo', playerId: this.playerId, pseudo: check.pseudo }) });
    } catch (err) {
      if (err.code === 'offline') return { ok: true, offline: true };
      throw err;
    }
  }

  /**
   * Ajoute un temps à la file puis tente l'envoi.
   * Seul le meilleur temps en attente de chaque course est gardé.
   * @returns {Promise<{ status: 'sent', rank:number, total:number } | { status: 'queued', reason:string } | { status: 'rejected', reason:string }>}
   */
  async submit(entry) {
    const list = this.pending.filter((e) => e.track !== entry.track || e.timeMs < entry.timeMs);
    if (!list.some((e) => e.track === entry.track)) list.push({ ...entry, queuedAt: Date.now() });
    this.saves.data.pendingScores = list;
    this.saves.saveNow();
    this.lastResults.delete(entry.track); // pas de résultat périmé d'un envoi précédent
    await this.flush();
    const still = this.pending.find((e) => e.track === entry.track && e.timeMs === entry.timeMs);
    if (this.lastResults.has(entry.track)) {
      const r = this.lastResults.get(entry.track);
      this.lastResults.delete(entry.track);
      return r;
    }
    if (still) return { status: 'queued', reason: this.lastQueueReason || 'Ton temps sera envoyé dès que le classement sera joignable.' };
    return { status: 'queued', reason: 'Ton temps sera envoyé dès que possible.' };
  }

  /** Envoie la file d'attente, un temps après l'autre. */
  flush() {
    if (this.flushing) return this.flushing;
    this.flushing = this._flush().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  async _flush() {
    const pseudo = this.saves.data.pseudo;
    if (!pseudo) return;
    clearTimeout(this.retryTimer);
    while (this.pending.length) {
      const entry = this.pending[0];
      try {
        const result = await request(API, {
          method: 'POST',
          body: JSON.stringify({ action: 'score', playerId: this.playerId, pseudo, ...entry, queuedAt: undefined }),
        });
        this.online = true;
        this._remove(entry);
        const prev = this.saves.data.submitted[entry.track];
        if (!prev || entry.timeMs < prev) this.saves.data.submitted[entry.track] = entry.timeMs;
        const r = { status: 'sent', rank: result.rank, total: result.total, improved: result.improved };
        this.lastResults.set(entry.track, r);
        this._emit({ type: 'sent', entry, result: r });
      } catch (err) {
        if (err.code === 'offline' || err.code === 'rate_limited' || err.status >= 500) {
          // on réessaiera : plus tard pour la limite d'envoi, au retour du réseau sinon
          this.online = err.code !== 'offline';
          this.lastQueueReason =
            err.code === 'rate_limited'
              ? 'Un temps vient d’être envoyé : celui-ci partira dans quelques secondes.'
              : 'Hors ligne : ton temps sera envoyé dès que le classement sera joignable.';
          const wait = err.code === 'rate_limited' ? Math.max(5, err.retryAfter || 30) : 60;
          this.retryTimer = setTimeout(() => this.flush(), wait * 1000);
          this._emit({ type: 'queued', entry, error: err });
          return;
        }
        // refus définitif (temps invalide, pseudo pris…) : le temps est retiré de la file
        this._remove(entry);
        const r = { status: 'rejected', reason: err.message, code: err.code };
        this.lastResults.set(entry.track, r);
        this._emit({ type: 'rejected', entry, error: err });
      }
    }
  }

  _remove(entry) {
    this.saves.data.pendingScores = this.pending.filter((e) => e !== entry);
    this.saves.saveNow();
  }
}
