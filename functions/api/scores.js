// API du classement en ligne (Cloudflare Pages Functions + D1).
//
// GET  /api/scores?track=col&player=<id>
//      → { top: [{ rank, pseudo, timeMs, car, date, mine }], me: {…} | null, total }
// POST /api/scores  { action: 'pseudo', playerId, pseudo }
//      → { ok: true, pseudo }                    (réserve ou change le pseudo)
// POST /api/scores  { action: 'score', playerId, pseudo, track, timeMs, splits, car }
//      → { ok: true, rank, total, improved }
//
// Vérifications côté serveur (le jeu n'est jamais cru sur parole) :
// - temps minimal par course, temps de passage cohérents avec le parcours réel et la vitesse maximale ;
// - un envoi de temps toutes les 30 s par adresse IP (empreinte hachée, l'adresse n'est pas gardée) ;
// - pseudo : 3 à 16 caractères, filtre de mots, unique (un pseudo appartient à un seul pilote) ;
// - un seul temps par pilote et par course : le meilleur.
// Erreurs : { error: code, message } avec 400 (refus), 409 (pseudo pris), 429 (trop tôt), 500.

import { RACES, MAX_POSSIBLE_SPEED } from '../../src/config/races.js';
import { CARS } from '../../src/config/cars.js';
import { TRACKS, buildRoute, buildGates, validateSplits } from '../../src/race/trackUtils.js';
import { buildRoadPaths } from '../../src/world/roadData.js';
import { checkPseudo, pseudoKey } from '../../src/net/pseudoRules.js';

const RATE_LIMIT_MS = 30_000;
const TOP_SIZE = 50;
const MAX_BODY = 8192;
const MAX_TIME_MS = 30 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CAR_IDS = new Set(CARS.map((c) => c.id));

// Portes de chaque course, calculées une seule fois par instance (mêmes routes que le jeu)
let gatesCache = null;
function gatesFor(trackId) {
  if (!gatesCache) {
    const roads = buildRoadPaths(2);
    gatesCache = {};
    // (les portes d'un parcours point à point ne dépendent pas de la longueur de la route)
    for (const [id, track] of Object.entries(TRACKS)) gatesCache[id] = buildGates(track, track.closed ? buildRoute(track, roads).length : 0);
  }
  return gatesCache[trackId];
}

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
  });
}

function fail(status, error, message, headers) {
  return json({ error, message }, status, headers);
}

/** Empreinte de l'adresse IP (SHA-256 avec un sel) : l'adresse elle-même n'est jamais enregistrée. */
async function ipHash(request, env) {
  const ip = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'local';
  const salt = env.IP_SALT || 'neodrift';
  const data = new TextEncoder().encode(`${salt}:${ip}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Rang d'un temps : 1 + nombre de temps meilleurs (à égalité, le plus ancien passe devant). */
async function rankOf(db, track, timeMs, createdAt) {
  const row = await db
    .prepare('SELECT COUNT(*) AS n FROM scores WHERE track = ?1 AND (time_ms < ?2 OR (time_ms = ?2 AND created_at < ?3))')
    .bind(track, timeMs, createdAt)
    .first();
  return (row?.n || 0) + 1;
}

async function totalOf(db, track) {
  const row = await db.prepare('SELECT COUNT(*) AS n FROM scores WHERE track = ?1').bind(track).first();
  return row?.n || 0;
}

// --- Lecture -----------------------------------------------------------------------------------

export async function onRequestGet({ request, env }) {
  if (!env.DB) return fail(503, 'offline', 'Base de données du classement non configurée.');
  const url = new URL(request.url);
  const track = url.searchParams.get('track');
  const player = url.searchParams.get('player') || '';
  if (!RACES[track]) return fail(400, 'bad_track', 'Course inconnue.');
  const db = env.DB;
  const { results } = await db
    .prepare(
      `SELECT s.time_ms, s.car, s.created_at, p.pseudo, (s.player_id = ?2) AS mine
       FROM scores s JOIN players p ON p.player_id = s.player_id
       WHERE s.track = ?1 ORDER BY s.time_ms ASC, s.created_at ASC LIMIT ?3`,
    )
    .bind(track, player, TOP_SIZE)
    .all();
  const top = results.map((r, i) => ({ rank: i + 1, pseudo: r.pseudo, timeMs: r.time_ms, car: r.car, date: r.created_at, mine: !!r.mine }));
  let me = null;
  if (UUID.test(player)) {
    const mine = await db
      .prepare('SELECT s.time_ms, s.car, s.created_at, p.pseudo FROM scores s JOIN players p ON p.player_id = s.player_id WHERE s.track = ?1 AND s.player_id = ?2')
      .bind(track, player)
      .first();
    if (mine) {
      me = { rank: await rankOf(db, track, mine.time_ms, mine.created_at), pseudo: mine.pseudo, timeMs: mine.time_ms, car: mine.car, date: mine.created_at, mine: true };
    }
  }
  return json({ top, me, total: await totalOf(db, track) });
}

// --- Écriture ----------------------------------------------------------------------------------

/** Crée le pilote ou change son pseudo. Renvoie une réponse d'erreur, ou null si tout va bien. */
async function upsertPlayer(db, playerId, rawPseudo) {
  const check = checkPseudo(rawPseudo);
  if (!check.ok) return fail(400, 'invalid_pseudo', check.reason);
  const key = pseudoKey(check.pseudo);
  const owner = await db.prepare('SELECT player_id FROM players WHERE pseudo_key = ?1').bind(key).first();
  if (owner && owner.player_id !== playerId) return fail(409, 'pseudo_taken', 'Ce pseudo est déjà pris. Choisis-en un autre.');
  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO players (player_id, pseudo, pseudo_key, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)
       ON CONFLICT(player_id) DO UPDATE SET pseudo = excluded.pseudo, pseudo_key = excluded.pseudo_key, updated_at = excluded.updated_at`,
    )
    .bind(playerId, check.pseudo, key, now)
    .run();
  return null;
}

async function handleScore(body, request, env) {
  const db = env.DB;
  const { playerId, pseudo, track, timeMs, splits, car } = body;
  if (!UUID.test(String(playerId || ''))) return fail(400, 'bad_player', 'Identifiant de pilote invalide.');
  const race = RACES[track];
  if (!race) return fail(400, 'bad_track', 'Course inconnue.');
  if (!CAR_IDS.has(car)) return fail(400, 'bad_car', 'Voiture inconnue.');
  if (!Number.isInteger(timeMs) || timeMs <= 0 || timeMs > MAX_TIME_MS) return fail(400, 'invalid_time', 'Temps invalide.');
  if (!Array.isArray(splits) || !splits.every(Number.isInteger)) return fail(400, 'invalid_splits', 'Temps de passage invalides.');

  // 1 envoi toutes les 30 s par adresse IP (mise à jour atomique : une seule requête gagne)
  const hash = await ipHash(request, env);
  const now = Date.now();
  const gate = await db
    .prepare(
      `INSERT INTO rate_limits (ip_hash, last_at) VALUES (?1, ?2)
       ON CONFLICT(ip_hash) DO UPDATE SET last_at = excluded.last_at WHERE rate_limits.last_at <= ?3`,
    )
    .bind(hash, now, now - RATE_LIMIT_MS)
    .run();
  if (!gate.meta.changes) {
    const row = await db.prepare('SELECT last_at FROM rate_limits WHERE ip_hash = ?1').bind(hash).first();
    const wait = Math.max(1, Math.ceil(((row?.last_at || now) + RATE_LIMIT_MS - now) / 1000));
    return fail(429, 'rate_limited', `Un temps vient d’être envoyé. Réessaie dans ${wait} s.`, { 'Retry-After': String(wait) });
  }
  // ménage occasionnel des empreintes anciennes
  if (Math.random() < 0.02) await db.prepare('DELETE FROM rate_limits WHERE last_at < ?1').bind(now - 86_400_000).run();

  if (timeMs < race.minTimeMs) return fail(400, 'invalid_time', 'Temps trop court pour cette course.');
  const reason = validateSplits(gatesFor(track), splits, timeMs, MAX_POSSIBLE_SPEED);
  if (reason) return fail(400, 'invalid_splits', `Temps de passage incohérents (${reason}).`);

  const playerError = await upsertPlayer(db, playerId, pseudo);
  if (playerError) return playerError;

  // on ne garde que le meilleur temps du pilote sur cette course
  const before = await db.prepare('SELECT time_ms FROM scores WHERE track = ?1 AND player_id = ?2').bind(track, playerId).first();
  const improved = !before || timeMs < before.time_ms;
  if (improved) {
    await db
      .prepare(
        `INSERT INTO scores (track, player_id, time_ms, splits, car, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(track, player_id) DO UPDATE SET time_ms = excluded.time_ms, splits = excluded.splits, car = excluded.car, created_at = excluded.created_at
         WHERE excluded.time_ms < scores.time_ms`,
      )
      .bind(track, playerId, timeMs, JSON.stringify(splits), car, now)
      .run();
  }
  const best = await db.prepare('SELECT time_ms, created_at FROM scores WHERE track = ?1 AND player_id = ?2').bind(track, playerId).first();
  return json({ ok: true, improved, rank: await rankOf(db, track, best.time_ms, best.created_at), total: await totalOf(db, track) });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return fail(503, 'offline', 'Base de données du classement non configurée.');
  const length = Number(request.headers.get('Content-Length') || 0);
  if (length > MAX_BODY) return fail(413, 'too_large', 'Requête trop volumineuse.');
  let body;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY) return fail(413, 'too_large', 'Requête trop volumineuse.');
    body = JSON.parse(text);
  } catch {
    return fail(400, 'bad_json', 'Requête illisible.');
  }
  if (!body || typeof body !== 'object') return fail(400, 'bad_json', 'Requête illisible.');
  try {
    if (body.action === 'pseudo') {
      if (!UUID.test(String(body.playerId || ''))) return fail(400, 'bad_player', 'Identifiant de pilote invalide.');
      const err = await upsertPlayer(env.DB, body.playerId, body.pseudo);
      return err || json({ ok: true, pseudo: checkPseudo(body.pseudo).pseudo });
    }
    if (body.action === 'score') return await handleScore(body, request, env);
    return fail(400, 'bad_action', 'Action inconnue.');
  } catch (err) {
    console.error(err);
    return fail(500, 'server_error', 'Le classement a rencontré une erreur. Réessaie plus tard.');
  }
}

/** Autres méthodes : refusées. */
export function onRequest({ request }) {
  return fail(405, 'method', `Méthode ${request.method} non acceptée.`, { Allow: 'GET, POST' });
}
