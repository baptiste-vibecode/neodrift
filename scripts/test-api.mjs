// Tests de l'API du classement contre le serveur local.
// Préparation :  npm run build  puis  npm run db:local  puis  npm run api  (dans un autre terminal)
// Usage :        npm run test:api            (ou : node scripts/test-api.mjs http://127.0.0.1:8788)
//
// Chaque test simule une adresse IP différente (en-tête CF-Connecting-IP, accepté par le serveur
// local) pour ne pas attendre 30 s entre deux envois.

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { TRACKS, buildRoute, buildGates } from '../src/race/trackUtils.js';
import { buildRoadPaths } from '../src/world/roadData.js';

const BASE = (process.argv[2] || 'http://127.0.0.1:8788') + '/api/scores';
const roads = buildRoadPaths(2);
const gates = Object.fromEntries(Object.entries(TRACKS).map(([id, t]) => [id, buildGates(t, buildRoute(t, roads).length)]));
let ipCounter = Math.floor(Math.random() * 200);

/** Temps de passage plausibles : vitesse moyenne `speed` m/s, départ arrêté. */
function fakeRun(track, speed) {
  const splits = gates[track].map((g) => Math.round(1500 + (g.distance / speed) * 1000));
  return { splits, timeMs: splits[splits.length - 1] };
}

async function call(method, body, { ip, query = '' } = {}) {
  const res = await fetch(BASE + query, {
    method,
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip || `10.0.${ipCounter >> 8}.${ipCounter++ & 255}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json(), headers: res.headers };
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  ok  ${name}`);
}

const suffix = Math.random().toString(36).slice(2, 7);
const alice = { id: randomUUID(), pseudo: `Alice${suffix}` };
const bob = { id: randomUUID(), pseudo: `Bob${suffix}` };

console.log(`API du classement (${BASE})`);

await test('lecture : course inconnue refusée', async () => {
  const r = await call('GET', null, { query: '?track=lune' });
  assert.equal(r.status, 400);
});

await test('pseudo : réservation, puis refus pour un autre pilote (même sans majuscules ni espaces)', async () => {
  let r = await call('POST', { action: 'pseudo', playerId: alice.id, pseudo: alice.pseudo });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('POST', { action: 'pseudo', playerId: bob.id, pseudo: alice.pseudo.toLowerCase() });
  assert.equal(r.status, 409);
  assert.equal(r.body.error, 'pseudo_taken');
  r = await call('POST', { action: 'pseudo', playerId: bob.id, pseudo: bob.pseudo });
  assert.equal(r.status, 200);
});

await test('pseudo : trop court ou injurieux refusé', async () => {
  let r = await call('POST', { action: 'pseudo', playerId: bob.id, pseudo: 'ab' });
  assert.equal(r.status, 400);
  r = await call('POST', { action: 'pseudo', playerId: bob.id, pseudo: 'c0nnard' });
  assert.equal(r.status, 400);
});

await test('temps valide enregistré et classé', async () => {
  const run = fakeRun('col', 26);
  const r = await call('POST', { action: 'score', playerId: alice.id, pseudo: alice.pseudo, track: 'col', car: 'pulse', ...run });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.improved, true);
  assert.ok(r.body.rank >= 1);
});

await test('un seul temps par pilote : un temps moins bon ne remplace pas le meilleur', async () => {
  const slow = fakeRun('col', 22);
  const r = await call('POST', { action: 'score', playerId: alice.id, pseudo: alice.pseudo, track: 'col', car: 'pulse', ...slow });
  assert.equal(r.status, 200);
  assert.equal(r.body.improved, false);
  const board = await call('GET', null, { query: `?track=col&player=${alice.id}` });
  const mine = board.body.top.filter((e) => e.mine);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].timeMs, fakeRun('col', 26).timeMs);
  assert.equal(board.body.me.pseudo, alice.pseudo);
});

await test('classement : meilleur temps en tête, ligne du joueur marquée', async () => {
  const fast = fakeRun('col', 30);
  const r = await call('POST', { action: 'score', playerId: bob.id, pseudo: bob.pseudo, track: 'col', car: 'kaze', ...fast });
  assert.equal(r.status, 200);
  const board = await call('GET', null, { query: `?track=col&player=${bob.id}` });
  const iBob = board.body.top.findIndex((e) => e.pseudo === bob.pseudo);
  const iAlice = board.body.top.findIndex((e) => e.pseudo === alice.pseudo);
  assert.ok(iBob >= 0 && iBob < iAlice);
  assert.equal(board.body.top[iBob].mine, true);
  assert.equal(board.body.top[iAlice].mine, false);
  assert.ok(!('player_id' in board.body.top[0]) && !('playerId' in board.body.top[0]), 'aucun identifiant exposé');
});

await test('temps trop court refusé', async () => {
  const run = fakeRun('col', 60); // 2 km en ~35 s : sous le minimum
  const r = await call('POST', { action: 'score', playerId: bob.id, pseudo: bob.pseudo, track: 'col', car: 'nova', ...run });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'invalid_time');
});

await test('temps de passage incohérents refusés', async () => {
  const run = fakeRun('lac', 30);
  const bad = [...run.splits];
  bad[2] = bad[1] + 50; // un tronçon parcouru à une vitesse impossible
  let r = await call('POST', { action: 'score', playerId: bob.id, pseudo: bob.pseudo, track: 'lac', car: 'nova', splits: bad, timeMs: run.timeMs });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'invalid_splits');
  r = await call('POST', { action: 'score', playerId: bob.id, pseudo: bob.pseudo, track: 'lac', car: 'nova', splits: run.splits.slice(1), timeMs: run.timeMs });
  assert.equal(r.status, 400);
  r = await call('POST', { action: 'score', playerId: bob.id, pseudo: bob.pseudo, track: 'lac', car: 'nova', splits: run.splits, timeMs: run.timeMs + 900 });
  assert.equal(r.status, 400);
});

await test('limite : un envoi toutes les 30 s par adresse IP', async () => {
  const ip = `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  const run = fakeRun('lac', 28);
  let r = await call('POST', { action: 'score', playerId: bob.id, pseudo: bob.pseudo, track: 'lac', car: 'nova', ...run }, { ip });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await call('POST', { action: 'score', playerId: bob.id, pseudo: bob.pseudo, track: 'lac', car: 'nova', ...run }, { ip });
  assert.equal(r.status, 429);
  assert.ok(Number(r.headers.get('Retry-After')) > 0);
});

await test('requêtes invalides refusées (identifiant, voiture, action, JSON)', async () => {
  const run = fakeRun('col', 25);
  let r = await call('POST', { action: 'score', playerId: 'pas-un-uuid', pseudo: 'Test', track: 'col', car: 'pulse', ...run });
  assert.equal(r.status, 400);
  r = await call('POST', { action: 'score', playerId: bob.id, pseudo: bob.pseudo, track: 'col', car: 'fusée', ...run });
  assert.equal(r.status, 400);
  r = await call('POST', { action: 'effacer' });
  assert.equal(r.status, 400);
  const res = await fetch(BASE, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{pas du json' });
  assert.equal(res.status, 400);
  const del = await fetch(BASE, { method: 'DELETE' });
  assert.equal(del.status, 405);
});

console.log(`\n${passed} tests réussis.`);
